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
 await check('R2 institutional index',async()=>{const r=await read('/api/today-dashboard?meta=1&refresh=1');let j;try{j=JSON.parse(r.text);}catch{throw Error('R2_META_HTTP_'+r.status);}if(r.status!==200||!j.generationId)throw Error('R2_META_'+(j.errorCode||r.status));return {status:r.status,generationId:j.generationId,tradeDate:j.tradeDate,totalShards:j.totalShards};});
 await check('R2 market heatmap',async()=>{const r=await read('/api/market-heatmap?refresh=1'),j=JSON.parse(r.text),d=j.data||j,stocks=d.stocks;if(r.status!==200||!Array.isArray(stocks)||!stocks.length||d.nasMarket?.verified!==true)throw Error('R2_MARKET_NOT_VERIFIED:'+String(j.errorCode||r.status));return {status:r.status,generationId:d.generationId,stocks:stocks.length,twse:stocks.filter(s=>s.market==='TWSE').length,tpex:stocks.filter(s=>s.market==='TPEx').length};});
 // Read the same three public GETs as the stock page. Optional upstream
 // coverage is reported separately from the deployment checks, without bodies.
 const stock3037={};
 for(const [name,query] of Object.entries({history:'history=1&adjusted=1',institutional:'secondary=1&dataset=institutional',etf:'secondary=1&dataset=etf'})){
  try{
   const r=await read('/api/stock?id=3037&'+query);
   const data=JSON.parse(r.text),margin=data.marginEstimate;
   const item=stock3037[name]={status:r.status,code:data.errorCode};
   if(r.status!==200||(data.id??data.symbol)!=='3037')continue;
   if(name==='history')Object.assign(item,{raw:data.raw?.length,through:data.latestDataDate,adjusted:data.adjusted?.length??0,
    adjustedThrough:data.adjustedLatestDataDate,reason:data.adjustmentReason,statusText:data.adjustmentStatus});
   if(name==='institutional')Object.assign(item,{date:data.institutionalDataDate,availability:data.marginAvailability,
    marginRelease:data.marginGeneration,marginThrough:data.marginTargetDate,
    marginDate:margin?.tradeDate,history:margin?.history?.length,balance:margin?.marginBalance,cost:margin?.estMarginCost,
    rate:margin?.estMaintenance,readError:data.providerStatus?.institutional?.r2?.errorCode});
   if(name==='etf')Object.assign(item,{basis:data.etfHoldingCoverage?.comparisonStatus,pairs:data.etfHoldingCoverage?.validatedPairs,eligible:data.etfHoldingCoverage?.eligiblePairs,
    matches:data.etfHoldingCoverage?.matchingFunds,comparison:data.etfDecisionFlow?.funds?.length??0,
    holdings:data.etfHoldings?.length,issuerDate:data.etfHoldingCoverage?.date});
  }catch{stock3037[name]={available:false};}
 }
 report.stock3037=stock3037;
 console.log(JSON.stringify({stock3037}));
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
