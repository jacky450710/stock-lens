import {auditMaCross} from './audit-ma-cross.mjs';
import {writeFile,mkdir} from 'node:fs/promises';
const base=process.env.SOURCE_URL||'https://stock-lens-unlocked-jacky.pages.dev',expected=process.env.EXPECTED_REVISION||process.env.GITHUB_SHA||'',attempts=Number(process.env.SMOKE_ATTEMPTS||40),report={url:base,expectedRevision:expected,checks:[],sourcePassed:false,startedAt:new Date().toISOString()};
const pause=ms=>new Promise(r=>setTimeout(r,ms)),read=async path=>{const r=await fetch(base+path,{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(25000)});return {status:r.status,text:await r.text(),headers:r.headers};};
const check=async(name,fn)=>{try{const detail=await fn();report.checks.push({name,pass:true,...detail});console.log(JSON.stringify({check:name,pass:true,...detail}));}catch(e){report.checks.push({name,pass:false,error:e.message});throw e;}};
try{
 let health;for(let i=0;i<attempts;i++){try{const r=await read('/api/runtime-status?verify='+Date.now());const j=JSON.parse(r.text);if(j.contract==='source-pages-runtime-v2'&&(!expected||j.revision===expected)){health={...r,value:j};break;}}catch{}if(i<attempts-1)await pause(15000);}
 if(!health)throw Error('PAGES_NEW_REVISION_NOT_OBSERVED');
 await check('runtime bindings',async()=>{if(health.status!==200||!health.value.ready)throw Error('SOURCE_RUNTIME_CONFIG_INVALID:'+JSON.stringify(health.value.checks));if(health.value.writesEnabled!==false)throw Error('SOURCE_NOT_READONLY');return {revision:health.value.revision,checks:health.value.checks,configured:health.value.configured};});
 await check('React homepage',async()=>{const r=await read('/');if(r.status!==200||!/Stock Lens|股析/.test(r.text)||!r.text.includes('<html'))throw Error('HOME_HTTP_'+r.status+':'+r.text.slice(0,150));const assets=[...r.text.matchAll(/(?:src|href)="(\/assets\/[^"?]+\.(?:js|css))"/g)].map(x=>x[1]);if(!assets.length)throw Error('HOME_NO_REACT_ASSETS');const a=await read(assets[0]);if(a.status!==200)throw Error('ASSET_HTTP_'+a.status);return {status:r.status,assetStatus:a.status,assets:assets.length};});
 await check('API mode',async()=>{const r=await read('/api/mode');if(r.status!==200||JSON.parse(r.text).mode!=='unlocked')throw Error('SOURCE_MODE_FAILED');return {status:r.status};});
 await check('read-only methods reject before API dispatch',async()=>{
  const results=[];
  for(const path of ['/api/mode','/api/today-dashboard','/api/market-heatmap','/api/market-flow']){
   const start=performance.now();
   const response=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',
    redirect:'manual',signal:AbortSignal.timeout(5000)});
   const detail=await response.json();
   if(response.status!==405||response.headers.get('Allow')!=='GET, HEAD, OPTIONS'||
      response.headers.get('Cache-Control')!=='private, no-store'||detail.errorCode!=='METHOD_NOT_ALLOWED')
    throw Error('SOURCE_METHOD_GATE:'+path+':'+response.status);
   results.push({path,status:response.status,ms:Math.round(performance.now()-start)});
  }
  return {results};
 });
 // Run against real R2 data. Coverage is independent of deploy and member admission.
 try{report.maCross=await auditMaCross(read);}
 catch(error){report.maCross={error:error.message};}
 console.log(JSON.stringify({maCrossCoverage:report.maCross}));
 await check('hot-stock ranking daily history',async()=>{
  const path='/api/today-dashboard?screen=hot-history-market',response=await read(path);
  if(response.status!==200)throw Error('HOT_HISTORY_HTTP_'+response.status);
  const history=JSON.parse(response.text);
  if(history.kind!=='hot-history-market'||!history.generationId||!Array.isArray(history.records)||
     !history.records.length||history.sources?.length!==history.totalShards||
     !history.records.some(row=>row.date===history.asOf&&row.closes?.length===20)){
   throw Error('HOT_HISTORY_INCOMPLETE');
  }
  await pause(350);
  const cached=await read(path);
  if(cached.status!==200||cached.text!==response.text||cached.headers.get('X-Edge-Cache')!=='HIT')throw Error('HOT_HISTORY_EDGE_CACHE');
  return {date:history.asOf,generation:history.generationId,shards:history.totalShards,
   stocks:history.records.length,bytes:Buffer.byteLength(response.text),cached:'HIT'};
 });
 await check('hot-stock ranking sparkline and industry coverage',async()=>{
  const [root,published]=await Promise.all([read('/api/today-dashboard?roots=1'),read('/api/today-dashboard?screen=daily')]);
  if(root.status!==200||published.status!==200)throw Error('HOT_TRENDS_MARKET_UNAVAILABLE');
  const {snapshot}=JSON.parse(root.text),date=snapshot.quoteDate||snapshot.date;
  const official=JSON.parse(published.text).industries??{},fine=new Set();
  const key=row=>row.market+':'+row.symbol;
  for(const sector of snapshot.sectorRanking??snapshot.sectors??[])for(const member of sector.members)fine.add(key(member));
  const eligible=snapshot.quotes.filter(q=>q.date===date&&/^[1-9]\d{3}$/.test(q.symbol)&&q.close>0&&q.shares>0);
  const top=eligible.filter(q=>Number.isFinite(q.pct)).sort((a,b)=>b.pct-a.pct||a.symbol.localeCompare(b.symbol)).slice(0,30);
  if(!top.length)throw Error('HOT_TRENDS_QUOTES_EMPTY');
  const specific=['TPEx:6697','TPEx:7767','TPEx:7714','TPEx:6263','TPEx:6910','TWSE:5203'];
  const keys=[...new Set([...top.map(key),...specific])],records=new Map();
  for(let i=0;i<keys.length;i+=6){
   const query=new URLSearchParams({screen:'hot-trends',date,symbols:keys.slice(i,i+6).sort().join(',')});
   const response=await read('/api/today-dashboard?'+query);
   if(response.status!==200)throw Error('HOT_TRENDS_HTTP_'+response.status);
   const data=JSON.parse(response.text);
   if(data.kind!=='hot-trends'||data.asOf!==date)throw Error('HOT_TRENDS_DATE');
   for(const item of data.records)records.set(key(item),item);
  }
  let intraday=0,daily=0,classifiedTop=0;
  for(const quote of top){
   const item=records.get(key(quote)),prior=quote.previousClose??(Number.isFinite(quote.change)?quote.close-quote.change:null);
   if(item?.prices?.length>=2&&prior>0&&!quote.changeComparisonOnly)intraday++;
   else if(item?.daily?.date===date&&item.daily.closes.length>=2&&item.daily.closes.at(-1)===quote.close)daily++;
   if(fine.has(key(quote))||item?.industry)classifiedTop++;
  }
  if(!intraday&&!daily)throw Error('HOT_TRENDS_EMPTY');
  return {date,scope:'strong ranking first page, cold browser',top:top.length,intraday,daily,
   missing:top.length-intraday-daily,classifiedTop,
   eligible:eligible.length,classified:eligible.filter(q=>fine.has(key(q))||official[key(q)]||records.get(key(q))?.industry).length,
   samples:Object.fromEntries(specific.map(id=>[id,records.get(id)?.industry??null]))};
 });
 await check('public API Edge Cache and end-to-end response time',async()=>{
  const snapshot=async path=>{
   const start=performance.now();
   let response;
   try{response=await read(path);}
   catch(error){
    return {status:null,error:error.name+': '+error.message,ms:Math.round(performance.now()-start)};
   }
   return {status:response.status,cache:response.headers.get('X-Edge-Cache'),
    policy:response.headers.get('Cache-Control'),bytes:Buffer.byteLength(response.text),
    ms:Math.round(performance.now()-start),pop:response.headers.get('CF-Ray')?.split('-').at(-1)};
  };
  const retryDelays=[3000,5000];
  const policy='public, s-maxage=60, stale-while-revalidate=300';
  const timings=[];
  for(const route of ['today-dashboard','market-heatmap','market-flow']){
   for(let attempt=1;attempt<=retryDelays.length+1;attempt++){
    // Each attempt needs a cold key, including retries after a successful MISS.
    const params=new URLSearchParams({view:'pages-deploy-'+process.env.GITHUB_RUN_ID+'-'+Date.now()+'-'+attempt});
    if(route==='market-heatmap')params.set('protocol','heatmap-v26');
    const path='/api/'+route+'?'+params;
    const first=await snapshot(path);
    let second=null;
    if(first.status===200&&first.cache==='MISS'&&first.policy===policy){
     await pause(350);
     second=await snapshot(path);
    }
    const timing={route,attempt,first,second};
    console.log(JSON.stringify({edgeTiming:timing}));
    if(second?.status===200&&second.cache==='HIT'&&second.bytes===first.bytes&&second.policy===policy){
     timings.push(timing);
     break;
    }
    const {status}=second??first;
    const retryable=status===null||(status>=500&&status<=599);
    const delay=retryDelays[attempt-1];
    if(!retryable||delay===undefined)
     throw Error('SOURCE_EDGE_CACHE_VERIFICATION:'+route+':'+JSON.stringify({attempt,first,second}));
    await pause(delay);
   }
  }
  return {timings};
 });
 await check('R2 institutional index',async()=>{const r=await read('/api/today-dashboard?meta=1&refresh=1');let j;try{j=JSON.parse(r.text);}catch{throw Error('R2_META_HTTP_'+r.status);}if(r.status!==200||!j.generationId)throw Error('R2_META_'+(j.errorCode||r.status));return {status:r.status,generationId:j.generationId,tradeDate:j.tradeDate,totalShards:j.totalShards};});
 await check('R2 market heatmap',async()=>{const r=await read('/api/market-heatmap?refresh=1'),j=JSON.parse(r.text),d=j.data||j,stocks=d.stocks;if(r.status!==200||!Array.isArray(stocks)||!stocks.length||d.nasMarket?.verified!==true)throw Error('R2_MARKET_NOT_VERIFIED:'+String(j.errorCode||r.status));return {status:r.status,generationId:d.generationId,stocks:stocks.length,twse:stocks.filter(s=>s.market==='TWSE').length,tpex:stocks.filter(s=>s.market==='TPEx').length};});
 // Read the same three public GETs as the stock page. Optional upstream
 // coverage is reported separately from the deployment checks, without bodies.
 const stock3037={};
 let institutionalDetail,rawHistory;
 for(const [name,query] of Object.entries({history:'history=1&adjusted=1',institutional:'secondary=1&dataset=institutional',etf:'secondary=1&dataset=etf'})){
  try{
   const r=await read('/api/stock?id=3037&'+query);
   const data=JSON.parse(r.text),margin=data.marginEstimate;
   const item=stock3037[name]={status:r.status,code:data.errorCode};
   if(r.status!==200||(data.id??data.symbol)!=='3037')continue;
   if(name==='history'){
    rawHistory=data.raw;
    Object.assign(item,{raw:data.raw?.length,through:data.latestDataDate,adjusted:data.adjusted?.length??0,
     adjustedThrough:data.adjustedLatestDataDate,reason:data.adjustmentReason,statusText:data.adjustmentStatus});
   }
   if(name==='institutional'){
    institutionalDetail=data;
    Object.assign(item,{release:data.institutionalGeneration,date:data.institutionalDataDate,availability:data.marginAvailability,
    marginRelease:data.marginGeneration,marginThrough:data.marginTargetDate,
    marginDate:margin?.tradeDate,history:margin?.history?.length,balance:margin?.marginBalance,cost:margin?.estMarginCost,
    rate:margin?.estMaintenance,readError:data.providerStatus?.institutional?.r2?.errorCode});
   }
   if(name==='etf')Object.assign(item,{basis:data.etfHoldingCoverage?.comparisonStatus,pairs:data.etfHoldingCoverage?.validatedPairs,eligible:data.etfHoldingCoverage?.eligiblePairs,
    matches:data.etfHoldingCoverage?.matchingFunds,comparison:data.etfDecisionFlow?.funds?.length??0,
    holdings:data.etfHoldings?.length,issuerDate:data.etfHoldingCoverage?.date});
  }catch{stock3037[name]={available:false};}
 }
 // Compare the real public summary and history page with the membership-independent
 // stock detail shape. Log only release evidence and counts, never full responses.
 const index=report.checks.find(entry=>entry.name==='R2 institutional index');
 const summary=await read('/api/institutional?symbol=3037');
 const page=await read('/api/institutional?symbol=3037&before=&refresh=1');
 const stock=JSON.parse(summary.text),paged=JSON.parse(page.text);
 const history=stock.history,rows=history?.days,last=rows?.at(-1),detail=institutionalDetail;
 const generation=index.generationId;
 const sameRelease=[stock.generationId,history?.generationId,stock.marginGeneration,paged.history?.generationId,
  paged.marginGeneration,detail?.marginGeneration,detail?.datasets?.institutional?.value?.generationId].every(id=>id===generation);
 const sameRows=!!last&&[detail?.institutionalHistory,paged.history?.retainedDays].every(list=>
  list?.length===rows.length&&rows.every((row,i)=>['date','foreign','trust','dealer','total'].every(k=>row[k]===list[i]?.[k])));
 const sameTotals=!!last&&['foreignNet','trustNet','dealerNet','institutionalTotal'].every((field,i)=>
  stock.data?.[field]===last[['foreign','trust','dealer','total'][i]]/1000);
 const sameMargin=[detail,paged].every(item=>item?.marginAvailability===stock.marginAvailability&&
  JSON.stringify(item?.marginEstimate)===JSON.stringify(stock.marginEstimate));
 stock3037.publication={status:summary.status,page:page.status,release:stock.generationId,date:stock.data?.date,
  basis:history?.verificationBasis,rows:rows?.length,proofDays:history?.proofDays,pendingDays:history?.pendingDays,
  reads:stock.r2?.attempts?.length,sameRelease,sameRows,sameTotals,sameMargin,error:stock.errorCode||stock.error};
 report.stock3037=stock3037;
 console.log(JSON.stringify({stock3037}));
 if(!sameRelease||!sameRows||!sameTotals||!sameMargin||last.date!==index.tradeDate||
    stock.data?.date!==last.date||detail?.institutionalDataDate!==last.date)
  throw Error('STOCK_3037_PUBLICATION_MISMATCH');
 // Read the optional products separately. The client only evaluates their
 // conditions if the corresponding individual-stock data is already loaded.
 const coverageRead=async path=>{
  try{const response=await read(path);return {status:response.status,data:JSON.parse(response.text)};}
  catch{return {status:null,data:null};}
 };
 const [distribution,revenue,minutes]=await Promise.all([
  coverageRead('/api/tdcc?symbol=3037'),
  coverageRead('/api/stock?id=3037&secondary=1&dataset=financials'),
  coverageRead('/api/intraday?id=3037&timeframe=15&published=1'),
 ]);
 const basis=last.date,finance=detail?.marginEstimate;
 const sessions=detail?.institutionalCalendar?.slice(-5)??[];
 const observed=Object.fromEntries(['foreign','trust'].map(key=>[key,{
  day:Number.isSafeInteger(last[key]),
  fiveSessions:sessions.length===5&&sessions.every(date=>rows.some(row=>row.date===date&&Number.isSafeInteger(row[key]))),
 }]));
 const tape=minutes.data?.dataDate===basis&&Array.isArray(minutes.data.bars)?minutes.data.bars:[];
 report.bullBearCoverage={symbol:'3037',date:basis,
  institutional:observed,financeChange:finance?.tradeDate===basis&&Number.isSafeInteger(finance.marginChange),
  shortChange:finance?.tradeDate===basis&&Number.isSafeInteger(finance.shortChange),
  dailyBars:rawHistory?.length??0,lastBar:rawHistory?.at(-1)?.date??null,
  tdcc:{status:distribution.status,weeks:distribution.data?.history?.filter(row=>row.date<=basis).slice(-2).map(row=>row.date)??[]},
  revenue:{status:revenue.status,months:revenue.data?.revenueHistory?.length??0,
   last:revenue.data?.revenueHistory?.at(-1)?.month??null},
  minutes:{status:minutes.status,barsOnBasis:tape.length,tail:['13:00','13:30'].every(time=>
   tape.some(bar=>!bar.provisional&&bar.completeness==='complete'&&Date.parse(bar.endTime)===Date.parse(basis+'T'+time+':00+08:00')))},
 };
 console.log(JSON.stringify({bullBearCoverage:report.bullBearCoverage}));
 // This optional publication can lag the daily feed. Log only episode metadata
 // and visible counts, never quote text. Stances and counts change over time.
 try {
  const stream=await read('/api/today-dashboard?screen=gooaye-mentions');
  const publication=JSON.parse(stream.text);
  const symbols=['2377','2330','2383','9933'];
  if(stream.status===200 && publication?.mentions && publication.latestEpisode){
   const samples={};
   for(const symbol of symbols){
    const rows=publication.mentions[symbol]??[];
    const response=await read('/api/today-dashboard?screen=gooaye&gooayeSymbol='+symbol);
    const result=JSON.parse(response.text);
    if(response.status!==200 || result.symbol!==symbol || !Array.isArray(result.mentions))throw Error('INVALID_SYMBOL_RESPONSE');
    samples[symbol]={published:rows.length,examples:rows.filter(row=>row?.stance==='舉例').length,
     visible:result.mentions.length,latest:result.mentions[0]?.stance??null};
   }
   report.gooaye={status:stream.status,episode:publication.latestEpisode.episode,samples};
  }else report.gooaye={status:stream.status,publicationAvailable:false};
 } catch {report.gooaye={publicationAvailable:false};}
 console.log(JSON.stringify({gooaye:report.gooaye}));
 await check('earnings calls publication route',async()=>{
  const r=await read('/api/today-dashboard?screen=earnings-calls'),j=JSON.parse(r.text);
  if(r.status===404&&j.errorCode==='NEWS_NOT_AVAILABLE')return {status:404,publicationAvailable:false};
  if(r.status!==200||j.documentType!=='stock-earnings-calls'||!j.bySymbol||typeof j.bySymbol!=='object')
   throw Error('EARNINGS_CALLS_ROUTE_'+String(j.errorCode||r.status));
  return {status:200,publicationAvailable:true,stocks:Object.keys(j.bySymbol).length};
 });
 await check('R2 read-only freshness evidence',async()=>{const r=await read('/api/data-status?audit=freshness'),j=JSON.parse(r.text);if(r.status!==200||j.diagnosticType!=='nas-source-freshness-v1'||j.readOnly!==true)throw Error('SOURCE_FRESHNESS_DIAGNOSTIC_FAILED');await mkdir('pages-verification',{recursive:true});await writeFile('pages-verification/freshness-status.json',JSON.stringify(j,null,2));return {status:r.status,observedAt:j.observedAt,objects:j.objects?.length};});
 // Availability is measured separately: a provider outage must not block an auth/UI repair.
 const minuteResults=[];for(const symbol of ['2330','3324'])for(const interval of [15,60])try{const r=await read('/api/intraday?id='+symbol+'&timeframe='+interval),j=JSON.parse(r.text);minuteResults.push({symbol,interval,status:r.status,pass:r.status===200&&j.intervalMinutes===interval&&j.validation?.valid===true&&j.bars?.length>0,source:j.source,dataDate:j.dataDate||null,fetchedAt:j.fetchedAt||null,bars:j.bars?.length||0,lastStart:j.bars?.at(-1)?.startTime||null,lastEnd:j.bars?.at(-1)?.endTime||null,complete:j.validation?.complete||false,stale:j.stale||false,errorCode:j.errorCode||null});}catch{minuteResults.push({symbol,interval,pass:false,errorCode:'MINUTE_AUDIT_REQUEST_FAILED'});}report.minuteDataPassed=minuteResults.every(r=>r.pass);report.checks.push({name:'15m and60m real data availability',pass:report.minuteDataPassed,nonBlockingProviderCheck:true,results:minuteResults});await writeFile('pages-verification/minutes-live-report.json',JSON.stringify(minuteResults,null,2));
 await check('mutations remain denied',async()=>{for(const path of ['/api/data-refresh','/api/admin','/']){const r=await fetch(base+path,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(25000)});if(r.status!==405)throw Error('MUTATION_NOT_DENIED:'+path+':'+r.status);}return {status:405};});report.sourcePassed=true;
}catch(e){report.error=e.message;process.exitCode=1;console.error(JSON.stringify({error:report.error}));}
finally{report.finishedAt=new Date().toISOString();await mkdir('pages-verification',{recursive:true});await writeFile('pages-verification/source-report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));}
