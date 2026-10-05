import {officialTpexRows} from '@/lib/official-market-source';
import {requestMarketJSON,UpstreamRequestError} from '@/lib/upstream-data';
import {env} from 'cloudflare:workers';
import {historyView,readPreparedHistory,historyJobKey,HISTORY_VERSION} from '@/lib/history-view';
import {analyze,Bar} from '@/lib/analysis';
import {analyzeFlow,hasCompleteChips} from '@/lib/flow-analysis';
import {stockNews} from '@/lib/stock-news';
import {marketSourceProxy} from '@/lib/market-source-proxy';
import stockCatalog from '@/lib/data/stocks.json';
import {parseTpex,parseTwseT86,toChipRows} from '@/lib/institutional';
import {summarizeChipDetail} from '@/lib/chip-detail';
import {readSnapshot,writeSnapshot} from '@/lib/server-snapshot';
import {adjustmentActions,yahooNativeRows} from '@/lib/timeframes';
import {canonicalFromStock} from '@/lib/institutional-canonical';
import {attachReadyInstitutional,readInstitutionalStock} from '@/lib/institutional-reader';
import {taipeiTradingCandidates,latestValidTradingDay} from '@/lib/latest-trading-day';
import {parseTpexDaily,parseTwseMiIndex} from '@/lib/market-daily';
import {canonicalDaily,DAILY_VERSION,type DailyRecord} from '@/lib/canonical-daily';
const TECHNICAL_SOURCE_VERSION='technical-native-v1';
const cache=new Map<string,{time:number,data:unknown}>();
const sourceHeaders={'Accept':'application/json,text/plain,*/*','Accept-Language':'zh-TW,zh;q=0.9','User-Agent':'Mozilla/5.0 (compatible; StockLens/1.0)','Referer':'https://www.twse.com.tw/'};
const secondaryPending=new Map<string,Promise<any>>();
async function secondaryData(id:string){
 const saved=await readSnapshot<any>(`stock-secondary:${id}`);if(saved&&Date.now()-saved.updatedAt<6*3600000)return saved.data;
 if(secondaryPending.has(id))return secondaryPending.get(id);
 const task=(async()=>{
  const start=new Date(Date.now()-450*86400000).toISOString().slice(0,10),short=new Date(Date.now()-45*86400000).toISOString().slice(0,10);
  const result=await Promise.allSettled([fm('TaiwanStockPER',id,short),fm('TaiwanStockMonthRevenue',id,start),json('https://openapi.twse.com.tw/v1/opendata/t187ap03_L'),fm('TaiwanStockMarginPurchaseShortSale',id,short),fm('TaiwanStockShareholding',id,short),fm('TaiwanStockSecuritiesLending',id,short),fm('TaiwanStockDividendResult',id,start),stockNews(id,stockCatalog.stocks.find(s=>s.id===id)?.name||id)]);
  const val=(i:number):any=>result[i].status==='fulfilled'?(result[i] as PromiseFulfilledResult<any>).value:[];
  const company=val(2).find((r:any)=>String(r['公司代號'])===id),news=val(7);
  const data={per:val(0).at(-1)||null,revenue:val(1).sort((a:any,b:any)=>a.date.localeCompare(b.date)).slice(-14),company:company?{name:company['公司名稱'],business:company['主要經營業務'],date:company['出表日期']}:null,chipDetail:summarizeChipDetail(val(3),val(4),val(5)),adjustmentActions:adjustmentActions(val(6)),news:news.news||[],newsStatuses:news.statuses||[],secondaryPending:false};
  await writeSnapshot(`stock-secondary:${id}`,data,null);return data;
 })().finally(()=>secondaryPending.delete(id));secondaryPending.set(id,task);return task;
}
async function json(url:string){const r=await fetch(url,{cache:'no-store',headers:sourceHeaders,signal:AbortSignal.timeout(18000)});if(!r.ok)throw Error(`資料來源回應 ${r.status}`);return r.json()}
async function fm(dataset:string,id:string,start:string){
 const u=new URL('https://api.finmindtrade.com/api/v4/data');u.search=new URLSearchParams({dataset,...(id?{data_id:id}:{}),...(start?{start_date:start}:{})}).toString();
 const token=(env as any).FINMIND_TOKEN||process.env.FINMIND_TOKEN,market=(stockCatalog as any).stocks?.find((x:any)=>x.id===id)?.market||'';
 const j=await requestMarketJSON(u,{symbol:id,market},{...sourceHeaders,...(token?{Authorization:'Bearer '+token}:{})});
 if(!Array.isArray(j.data))throw new UpstreamRequestError(200,{error:'UPSTREAM_SCHEMA_INVALID'});return j.data;
}
async function twseT86(date:string){let last:unknown;for(const host of ['www.twse.com.tw','wwwc.twse.com.tw'])try{const j=await json(`https://${host}/rwd/zh/fund/T86?response=json&selectType=ALLBUT0999&date=${date.replaceAll('-','')}`);if(j?.stat==='OK'&&Array.isArray(j.data)&&j.data.length)return j;last=Error(String(j?.stat||'empty'))}catch(e){last=e}try{const j=await marketSourceProxy({kind:'t86',date:date.replaceAll('-','')});if(j?.stat==='OK'&&Array.isArray(j.data)&&j.data.length)return j}catch(e){last=e}throw last||Error('TWSE T86 unavailable')}
async function twseDaily(date:string){let last:unknown;for(const host of ['www.twse.com.tw','wwwc.twse.com.tw'])try{const j=await json(`https://${host}/rwd/zh/afterTrading/MI_INDEX?response=json&type=ALLBUT0999&date=${date}`),rows=parseTwseMiIndex(j,date);if(j?.stat==='OK'&&String(j.date)===date&&rows.length)return rows;last=Error('TWSE daily empty')}catch(e){last=e}throw last||Error('TWSE daily unavailable')}
async function stockData(req:Request){const url=new URL(req.url),id=url.searchParams.get('id')||'',force=url.searchParams.get('refresh')==='1',background=url.searchParams.get('background')==='1';if(!/^\d{4,6}$/.test(id))return Response.json({error:'請輸入 4–6 位台股代號，例如 2383、2330 或 0050。'},{status:400});const hit=cache.get(id);if(!force&&!background&&hit&&Date.now()-hit.time<300000)return Response.json({...hit.data as any,cacheStatus:'memory',needsRevalidation:Date.now()-hit.time>60000},{headers:{'Cache-Control':'public, max-age=30, stale-while-revalidate=300'}});if(!force&&!background){const stored=await readSnapshot<any>(`stock:${id}`);if(stored?.data?.bars?.length){cache.set(id,{time:stored.updatedAt,data:stored.data});return Response.json({...stored.data,cacheStatus:'snapshot',needsRevalidation:stored.data.technicalDataVersion!==TECHNICAL_SOURCE_VERSION||stored.data.dailyVersion!==DAILY_VERSION||Date.now()-stored.updatedAt>60000,snapshotUpdatedAt:new Date(stored.updatedAt).toISOString()},{headers:{'Cache-Control':'public, max-age=30, stale-while-revalidate=300'}})}}
 const market=(stockCatalog as any).stocks?.find((x:any)=>x.id===id)?.market||'';
 const start=new Date(Date.now()-400*86400000).toISOString().slice(0,10),short=new Date(Date.now()-45*86400000).toISOString().slice(0,10);
 const result=await Promise.allSettled([fm('TaiwanStockPrice',id,start),...Array.from({length:11},()=>Promise.resolve([]))]);
 const val=(i:number):any[]=>result[i].status==='fulfilled'?(result[i] as PromiseFulfilledResult<any>).value:[];
 const dailyWarnings:string[]=[];
 let bars:(Bar & Partial<DailyRecord>)[]=[],source='FinMind 日成交資料';let name=val(1).filter(x=>x.stock_id===id).sort((a,b)=>b.date.localeCompare(a.date))[0];
 try{
  if(result[0].status==='rejected')throw result[0].reason;
  if(!val(0).length)throw Error('EMPTY_RAW_UPSTREAM');
  if(val(0).some(r=>String(r.stock_id)!==id))throw Error('RAW_SYMBOL_MISMATCH');
  bars=canonicalDaily(val(0).map(x=>({date:x.date,open:x.open,high:x.max,low:x.min,close:x.close,volume:x.Trading_Volume,previousClose:Number.isFinite(x.spread)?x.close-x.spread:null,turnoverValue:Number.isFinite(x.Trading_money)?x.Trading_money:null,source:'FinMind TaiwanStockPrice'})),id,market,'FinMind TaiwanStockPrice');
  if(!bars.length)throw Error('EMPTY_COMPLETED_RAW_UPSTREAM');
 }catch(e){dailyWarnings.push('FinMind raw: '+(e instanceof UpstreamRequestError?'UPSTREAM_HTTP_'+(e.httpStatus??'NETWORK'):e instanceof Error?e.message:'REQUEST_FAILED'));}
 if(bars.length<60){for(const market of ['TW','TWO']){try{let j;try{j=await json(`https://query1.finance.yahoo.com/v8/finance/chart/${id}.${market}?range=1y&interval=1d&events=div,splits`)}catch{j=await marketSourceProxy({kind:'yahoo',id,market})}const r=j.chart.result[0],q=r.indicators.quote[0];if(r.meta?.symbol!==`${id}.${market}`)throw Error('YAHOO_SYMBOL_MISMATCH');const {providerRaw}=yahooNativeRows(r,id);const native=providerRaw.map((b,i)=>({date:b.date,open:b.open,high:b.max,low:b.min,close:b.close,volume:q.volume[i],source:'Yahoo Finance unadjusted daily OHLC (explicit split reversal)'}));const validated=canonicalDaily(native,id,market,'Yahoo Finance native daily OHLC');if(!validated.length)throw Error('EMPTY_YAHOO_RAW_UPSTREAM');bars=validated;source='Yahoo Finance 日線（備援通道，可能延遲）';name=name||{stock_name:r.meta.shortName||r.meta.longName||id,industry_category:'產業資料未取得'};break}catch{}}}
 // The analysis series must use the same official latest-close record as the ranking pipeline.
 try{const candidates=taipeiTradingCandidates(10);let official:any=null;for(const date of candidates){const saved=(await readSnapshot<any>('market-session:official-v1:'+date))?.data;official=(market==='上櫃'?saved?.tpexDaily:saved?.twDaily?.rows)?.find((p:any)=>p.symbol===id);if(official)break}if(!official&&market==='上櫃'){official=(await officialTpexRows('prices',candidates[0].replaceAll('-',''))).filter(r=>r.symbol===id&&r.open!==null&&r.high!==null&&r.low!==null&&r.close!==null&&r.volume!==null).sort((a,b)=>b.tradeDate.localeCompare(a.tradeDate))[0]||null}else if(!official){const latest=await latestValidTradingDay(twseDaily,(rows,date)=>rows.some(r=>r.symbol===id&&r.tradeDate===date&&r.open!==null&&r.high!==null&&r.low!==null&&r.close!==null&&r.volume!==null));official=latest.data.find(r=>r.symbol===id)||null}if(official){bars=[...bars.filter(b=>b.date!==official.tradeDate),{date:official.tradeDate,open:official.open,high:official.high,low:official.low,close:official.close,volume:official.volume,previousClose:official.previousClose,turnoverValue:official.turnoverValue,source:official.source}];source=`${official.source}（最新有效日）`}}catch(e){dailyWarnings.push(e instanceof Error?e.message:'官方日線更新失敗')}
 bars=canonicalDaily(bars,id,market,source);
 const priceDataDate=bars.at(-1)?.date;
 if(!bars.length)return Response.json({error:'未取得有效歷史行情。可能是股號不存在，或資料來源限制連線。請稍後重試。'},{status:503});
 const news:any[]=[],newsStatuses:string[]=['背景載入'];

 const company=val(5).find(x=>x['公司代號']===id);
 const ready=await readInstitutionalStock(id),chips:any[]=[],chipSource=ready.source,chipAttempts:string[]=['shared canonical snapshot'];

 const roc=(s:string)=>s&&s.length===7?`${Number(s.slice(0,3))+1911}-${s.slice(3,5)}-${s.slice(5)}`:s;
 const pv=val(6).find(x=>x.Code===id),rv=val(7).find(x=>x['公司代號']===id);const per=val(3).at(-1)||(pv?{date:roc(pv.Date),PER:Number(pv.PEratio)||null,PBR:Number(pv.PBratio)||null,dividend_yield:Number(pv.DividendYield)||null}:null);
 const revenues=val(4).sort((a,b)=>a.date.localeCompare(b.date)).slice(-14);if(!revenues.length&&rv)revenues.push({date:roc(rv['出表日期']),revenue:Number(rv['營業收入-當月營收'])*1000,revenue_year:Number(rv['資料年月'].slice(0,3))+1911,revenue_month:Number(rv['資料年月'].slice(3)),yoy:Number(rv['營業收入-去年同月增減(%)']),mom:Number(rv['營業收入-上月比較增減(%)']),note:rv['備註']});
 const chipDetail=summarizeChipDetail(val(8),val(9),val(10));
 const flowAnalysis=analyzeFlow(bars,chips,chipSource,new Date(),ready.days,ready.institutionalTradingDates),actions=adjustmentActions(val(11));
 const anomaly=ready.anomaly;
 const data={id,technicalDataVersion:TECHNICAL_SOURCE_VERSION,rawPriceBasis:'native',priceMode:'raw',dataDate:priceDataDate,sourceRevision:TECHNICAL_SOURCE_VERSION+':'+id+':'+priceDataDate+':'+Date.now(),fallbackUsed:source.includes('備援')||bars.some(b=>b.source?.includes('Yahoo')),errorReason:dailyWarnings.join('; ')||null,secondaryPending:true,dailyVersion:DAILY_VERSION,needsRevalidation:false,priceDataDate,latestCompletedDailyBarDate:priceDataDate,checkedAt:new Date().toISOString(),dailyWarnings,market:market||'市場別未判定',name:company?.['公司簡稱']||name?.stock_name||stockCatalog.stocks.find(s=>s.id===id)?.name||id,industry:rv?.['產業別']||name?.industry_category||'產業資料未取得',bars,adjustmentActions:actions,analysis:analyze(bars,id),flowAnalysis,institutionalDataDate:flowAnalysis.displayDate,institutionalAnomaly:anomaly,chipDiagnostics:{quoteDate:flowAnalysis.quoteDate,institutionalDate:flowAnalysis.displayDate,source:chipSource,status:flowAnalysis.status,attempts:chipAttempts},chips,chipDetail,per,revenue:revenues,company:company?{name:company['公司名稱'],business:company['主要經營業務'],date:company['出表日期']}:null,news,newsStatuses,source,fetchedAt:new Date().toISOString(),cacheStatus:'refreshed',warnings:result.map((r,i)=>r.status==='rejected'?['FinMind 行情','公司分類','法人籌碼','估值','月營收','公司簡介','證交所估值','證交所營收','融資融券','外資持股','借券成交','除權息／公司行動'][i]:null).filter(Boolean)};if(cache.size>100)cache.delete(cache.keys().next().value!);cache.set(id,{time:Date.now(),data});await writeSnapshot(`stock:${id}`,data,flowAnalysis.quoteDate);return Response.json(data,{headers:{'Cache-Control':force?'no-store':'public, max-age=30, stale-while-revalidate=300'}});
}
export async function POST(req:Request){try{const response=await stockData(req);if(!response.ok)return response;const data=await response.json();try{return Response.json(await attachReadyInstitutional(data),{headers:response.headers})}catch(e){console.error('Anomaly enrichment unavailable',e);return Response.json({...data,institutionalAnomaly:null,institutionalAnomalies:[],anomalyStatus:'REQUEST_FAILED'},{headers:response.headers})}}catch(e){console.error('Stock analysis failed',e);return Response.json({error:e instanceof Error?e.message:'行情資料暫時無法完成分析，請稍後再試。'},{status:503,headers:{'Cache-Control':'no-store'}})}}
// Trial's existing parent bridge can provide raw K without populating the
// shared core D1. Background preparation initializes server data once; it never
// trusts uploaded candles and does not change the parent account/quota path.
const historySeeds=new Map<string,Promise<void>>();
async function ensureRawHistory(id:string){
 if((await readSnapshot<any>('stock:'+id))?.data?.bars?.length)return;
 if(historySeeds.has(id))return historySeeds.get(id);
 const task=(async()=>{const r=await stockData(new Request('http://stock-core/api/stock?id='+id+'&background=1',{method:'POST'}));if(!r.ok){const j=await r.json();throw Error(j.error||'RAW_HISTORY_INITIALIZATION_FAILED');}})().finally(()=>historySeeds.delete(id));
 historySeeds.set(id,task);return task;
}
export async function prepareTechnicalHistory(id:string,force=false){
 const job=(await readSnapshot<any>(historyJobKey(id)))?.data;if(!force&&job?.nextRetryAt>Date.now())return readPreparedHistory(id);
 try{await ensureRawHistory(id);return await historyView(id,force,fm);}
 catch{try{await writeSnapshot(historyJobKey(id),{status:'FAILED',failureStage:'RAW_OHLC',code:'RAW_HISTORY_INITIALIZATION_FAILED',nextRetryAt:Date.now()+30000},null);}catch{}return readPreparedHistory(id);}
}
export async function GET(req:Request){
 const u=new URL(req.url),id=u.searchParams.get('id')||'';
 if(u.searchParams.get('secondary')==='1'&&/^\d{4,6}$/.test(id)){try{return Response.json(await secondaryData(id),{headers:{'Cache-Control':'public, max-age=300'}})}catch{return Response.json({error:'公司與次要資料暫時無法取得'},{status:503})}}
 if(u.searchParams.get('history')==='1'&&/^\d{4,6}$/.test(id)){
  const pm=u.searchParams.get('priceMode')||'adjusted',tf=u.searchParams.get('timeframe')||'day';
  if(!['raw','adjusted'].includes(pm)||!['day','week','month'].includes(tf))return Response.json({error:'INVALID_TECHNICAL_VIEW_PARAMETERS'},{status:400});
  // Read only. The production Worker prepares this payload with waitUntil.
  const data=await readPreparedHistory(id),adjusted=pm==='adjusted'&&data.adjustmentStatus==='VALIDATED'&&!!data.adjusted?.length,mode=adjusted?'adjusted':'raw';
  return Response.json({...data,refreshPending:data.refreshPending||u.searchParams.get('refresh')==='1',priceMode:mode,requestedMode:pm,timeframe:tf,dataDate:data.latestDataDate,source:adjusted?data.adjustmentSource:data.raw.at(-1)?.source,fallbackUsed:pm!==mode,sourceFallbackUsed:data.diagnostics.fallbackUsed,cacheKeys:{raw:[HISTORY_VERSION,id,tf,'raw',data.sourceRevision].join(':'),adjusted:[HISTORY_VERSION,id,tf,'adjusted',data.sourceRevision].join(':')}},{headers:{'Cache-Control':'no-store'}});
 }
 return Response.json({error:'請從網站搜尋列送出分析。'},{status:405,headers:{Allow:'POST','Cache-Control':'no-store'}});
}
