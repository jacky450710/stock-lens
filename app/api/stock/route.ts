import {requestMarketJSON,UpstreamRequestError} from '@/lib/upstream-data';
import {env} from 'cloudflare:workers';
import {historyView} from '@/lib/history-view';
import {analyze,Bar} from '@/lib/analysis';
import {analyzeFlow,hasCompleteChips} from '@/lib/flow-analysis';
import {stockNews} from '@/lib/stock-news';
import {marketSourceProxy} from '@/lib/market-source-proxy';
import stockCatalog from '@/lib/data/stocks.json';
import {parseTpex,parseTwseT86,toChipRows} from '@/lib/institutional';
import {summarizeChipDetail} from '@/lib/chip-detail';
import {readSnapshot,writeSnapshot} from '@/lib/server-snapshot';
import {adjustmentActions} from '@/lib/timeframes';
import {institutionalAnomaly} from '@/lib/institutional-anomaly';
import {latestValidTradingDay} from '@/lib/latest-trading-day';
import {parseTpexDaily,parseTwseMiIndex} from '@/lib/market-daily';
import {canonicalDaily,DAILY_VERSION,type DailyRecord} from '@/lib/canonical-daily';
const cache=new Map<string,{time:number,data:unknown}>();
const sourceHeaders={'Accept':'application/json,text/plain,*/*','Accept-Language':'zh-TW,zh;q=0.9','User-Agent':'Mozilla/5.0 (compatible; StockLens/1.0)','Referer':'https://www.twse.com.tw/'};
async function json(url:string){const r=await fetch(url,{cache:'no-store',headers:sourceHeaders,signal:AbortSignal.timeout(18000)});if(!r.ok)throw Error(`資料來源回應 ${r.status}`);return r.json()}
async function fm(dataset:string,id:string,start:string){
 const u=new URL('https://api.finmindtrade.com/api/v4/data');u.search=new URLSearchParams({dataset,...(id?{data_id:id}:{}),...(start?{start_date:start}:{})}).toString();
 const token=(env as any).FINMIND_TOKEN||process.env.FINMIND_TOKEN,market=(stockCatalog as any).stocks?.find((x:any)=>x.id===id)?.market||'';
 const j=await requestMarketJSON(u,{symbol:id,market},{...sourceHeaders,...(token?{Authorization:'Bearer '+token}:{})});
 if(!Array.isArray(j.data))throw new UpstreamRequestError(200,{error:'UPSTREAM_SCHEMA_INVALID'});return j.data;
}
async function twseT86(date:string){let last:unknown;for(const host of ['www.twse.com.tw','wwwc.twse.com.tw'])try{const j=await json(`https://${host}/rwd/zh/fund/T86?response=json&selectType=ALLBUT0999&date=${date.replaceAll('-','')}`);if(j?.stat==='OK'&&Array.isArray(j.data)&&j.data.length)return j;last=Error(String(j?.stat||'empty'))}catch(e){last=e}try{const j=await marketSourceProxy({kind:'t86',date:date.replaceAll('-','')});if(j?.stat==='OK'&&Array.isArray(j.data)&&j.data.length)return j}catch(e){last=e}throw last||Error('TWSE T86 unavailable')}
async function twseDaily(date:string){let last:unknown;for(const host of ['www.twse.com.tw','wwwc.twse.com.tw'])try{const j=await json(`https://${host}/rwd/zh/afterTrading/MI_INDEX?response=json&type=ALLBUT0999&date=${date}`),rows=parseTwseMiIndex(j,date);if(j?.stat==='OK'&&String(j.date)===date&&rows.length)return rows;last=Error('TWSE daily empty')}catch(e){last=e}throw last||Error('TWSE daily unavailable')}
async function stockData(req:Request){const url=new URL(req.url),id=url.searchParams.get('id')||'',force=url.searchParams.get('refresh')==='1',background=url.searchParams.get('background')==='1';if(!/^\d{4,6}$/.test(id))return Response.json({error:'請輸入 4–6 位台股代號，例如 2383、2330 或 0050。'},{status:400});const hit=cache.get(id);if(!force&&!background&&hit&&Date.now()-hit.time<300000)return Response.json({...hit.data as any,cacheStatus:'memory',needsRevalidation:Date.now()-hit.time>60000},{headers:{'Cache-Control':'public, max-age=30, stale-while-revalidate=300'}});if(!force&&!background){const stored=await readSnapshot<any>(`stock:${id}`);if(stored?.data?.bars?.length){cache.set(id,{time:stored.updatedAt,data:stored.data});return Response.json({...stored.data,cacheStatus:'snapshot',needsRevalidation:stored.data.dailyVersion!==DAILY_VERSION||Date.now()-stored.updatedAt>60000,snapshotUpdatedAt:new Date(stored.updatedAt).toISOString()},{headers:{'Cache-Control':'public, max-age=30, stale-while-revalidate=300'}})}}
 const market=(stockCatalog as any).stocks?.find((x:any)=>x.id===id)?.market||'';
 const start=new Date(Date.now()-400*86400000).toISOString().slice(0,10),short=new Date(Date.now()-45*86400000).toISOString().slice(0,10);
 const result=await Promise.allSettled([fm('TaiwanStockPrice',id,start),fm('TaiwanStockInfo','',''),fm('TaiwanStockInstitutionalInvestorsBuySell',id,short),fm('TaiwanStockPER',id,short),fm('TaiwanStockMonthRevenue',id,new Date(Date.now()-450*86400000).toISOString().slice(0,10)),json('https://openapi.twse.com.tw/v1/opendata/t187ap03_L'),json('https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL'),json('https://openapi.twse.com.tw/v1/opendata/t187ap05_L'),fm('TaiwanStockMarginPurchaseShortSale',id,short),fm('TaiwanStockShareholding',id,short),fm('TaiwanStockSecuritiesLending',id,short),fm('TaiwanStockDividendResult',id,start)]);
 const val=(i:number):any[]=>result[i].status==='fulfilled'?(result[i] as PromiseFulfilledResult<any>).value:[];
 let bars:(Bar & Partial<DailyRecord>)[]=val(0).map(x=>({date:x.date,open:x.open,high:x.max,low:x.min,close:x.close,volume:x.Trading_Volume,previousClose:Number.isFinite(x.spread)?x.close-x.spread:null,turnoverValue:Number.isFinite(x.Trading_money)?x.Trading_money:null}));let source='FinMind 日成交資料';let name=val(1).filter(x=>x.stock_id===id).sort((a,b)=>b.date.localeCompare(a.date))[0];
 if(bars.length<60){for(const market of ['TW','TWO']){try{let j;try{j=await json(`https://query1.finance.yahoo.com/v8/finance/chart/${id}.${market}?range=1y&interval=1d`)}catch{j=await marketSourceProxy({kind:'yahoo',id,market})}const r=j.chart.result[0],q=r.indicators.quote[0];bars=r.timestamp.map((t:number,i:number)=>({date:new Date(t*1000).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),open:q.open[i],high:q.high[i],low:q.low[i],close:q.close[i],volume:q.volume[i]}));source='Yahoo Finance 日線（備援通道，可能延遲）';name=name||{stock_name:r.meta.shortName||r.meta.longName||id,industry_category:'產業資料未取得'};break}catch{}}}
 const dailyWarnings:string[]=[];
 // The analysis series must use the same official latest-close record as the ranking pipeline.
 try{let official:any=null;if(market==='上櫃'){official=parseTpexDaily(await json('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes')).filter(r=>r.symbol===id&&r.open!==null&&r.high!==null&&r.low!==null&&r.close!==null&&r.volume!==null).sort((a,b)=>b.tradeDate.localeCompare(a.tradeDate))[0]||null}else{const latest=await latestValidTradingDay(twseDaily,(rows,date)=>rows.some(r=>r.symbol===id&&r.tradeDate===date&&r.open!==null&&r.high!==null&&r.low!==null&&r.close!==null&&r.volume!==null));official=latest.data.find(r=>r.symbol===id)||null}if(official){bars=[...bars.filter(b=>b.date!==official.tradeDate),{date:official.tradeDate,open:official.open,high:official.high,low:official.low,close:official.close,volume:official.volume,previousClose:official.previousClose,turnoverValue:official.turnoverValue,source:official.source}];source=`${official.source}（最新有效日）`}}catch(e){dailyWarnings.push(e instanceof Error?e.message:'官方日線更新失敗')}
 bars=canonicalDaily(bars,id,market,source);
 const priceDataDate=bars.at(-1)?.date;
 if(bars.length<60)return Response.json({error:'未取得足夠的歷史行情。可能是股號不存在、上市未滿 60 日，或資料來源限制連線。請稍後重試。'},{status:503});
 const {news,statuses:newsStatuses}=await stockNews(id,name?.stock_name||id);

 const company=val(5).find(x=>x['公司代號']===id);let chips=val(2).filter(x=>x.stock_id===id).sort((a,b)=>a.date.localeCompare(b.date));let chipSource=chips.length?'FinMind':'未取得';const chipAttempts:string[]=[];
 // Official market feed is authoritative. Search backward across actual quote dates and keep the nearest complete institutional day.
 const candidateDates=bars.slice(-12).map(b=>b.date).reverse();
 if(market==='上櫃'){
  try{
   chipAttempts.push('TPEx latest snapshot');
   const tpexRows=parseTpex(await json('https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading'));
   const latest=tpexRows.filter(x=>x.id===id&&x.date<=candidateDates[0]).sort((a,b)=>b.date.localeCompare(a.date))[0];
   if(latest){const fixed=toChipRows(tpexRows.filter(x=>x.date===latest.date),id);if(hasCompleteChips(fixed,latest.date)){chips=[...chips.filter(x=>x.date!==latest.date),...fixed];chipSource='TPEx 三大法人 OpenAPI（官方優先）'}}
 }catch(e){chipAttempts.push(`TPEx failed: ${e instanceof Error?e.message:'unknown'}`)}
 }else{
  for(const dt of candidateDates)try{const normalized=parseTwseT86(await twseT86(dt)),fixed=toChipRows(normalized,id);if(!fixed.length||!normalized.some(x=>x.id===id&&x.date===dt)||!hasCompleteChips(fixed,dt))throw Error('指定日期個股欄位不完整');chips=[...chips.filter(x=>x.date!==dt),...fixed];chipSource='TWSE T86（官方優先／最近有效交易日）';chipAttempts.push(`TWSE ${dt} ok`);break}catch{chipAttempts.push(`TWSE ${dt} unavailable`)}
 }
 // If the quote date is newer than the latest institutional publication, preserve the latest valid institutional date instead of displaying zero or "未取得".
 chips.sort((a,b)=>a.date.localeCompare(b.date));

 const roc=(s:string)=>s&&s.length===7?`${Number(s.slice(0,3))+1911}-${s.slice(3,5)}-${s.slice(5)}`:s;
 const pv=val(6).find(x=>x.Code===id),rv=val(7).find(x=>x['公司代號']===id);const per=val(3).at(-1)||(pv?{date:roc(pv.Date),PER:Number(pv.PEratio)||null,PBR:Number(pv.PBratio)||null,dividend_yield:Number(pv.DividendYield)||null}:null);
 const revenues=val(4).sort((a,b)=>a.date.localeCompare(b.date)).slice(-14);if(!revenues.length&&rv)revenues.push({date:roc(rv['出表日期']),revenue:Number(rv['營業收入-當月營收'])*1000,revenue_year:Number(rv['資料年月'].slice(0,3))+1911,revenue_month:Number(rv['資料年月'].slice(3)),yoy:Number(rv['營業收入-去年同月增減(%)']),mom:Number(rv['營業收入-上月比較增減(%)']),note:rv['備註']});
 const chipDetail=summarizeChipDetail(val(8),val(9),val(10));
 const flowAnalysis=analyzeFlow(bars,chips,chipSource),actions=adjustmentActions(val(11));
 const chipNumber=(value:any)=>typeof value==='number'?value:Number(String(value??'').replaceAll(',',''));
 const anomalyDays=bars.slice(-21).map(bar=>{const at=(names:string[])=>{let total=0;for(const name of names){const row=chips.find((x:any)=>x.date===bar.date&&x.name===name),buy=chipNumber(row?.buy),sell=chipNumber(row?.sell);if(!Number.isFinite(buy)||!Number.isFinite(sell))return null;total+=buy-sell}return total};return {date:bar.date,foreign:at(['Foreign_Investor','Foreign_Dealer']),trust:at(['Investment_Trust']),dealer:at(['Dealer_self','Dealer_Hedging']),volume:bar.volume}});
 const anomaly=institutionalAnomaly(anomalyDays);
 const data={id,dailyVersion:DAILY_VERSION,needsRevalidation:false,priceDataDate,latestCompletedDailyBarDate:priceDataDate,checkedAt:new Date().toISOString(),dailyWarnings,market:market||'市場別未判定',name:company?.['公司簡稱']||name?.stock_name||id,industry:rv?.['產業別']||name?.industry_category||'產業資料未取得',bars,adjustmentActions:actions,analysis:analyze(bars,id),flowAnalysis,institutionalDataDate:flowAnalysis.displayDate,institutionalAnomaly:anomaly,chipDiagnostics:{quoteDate:flowAnalysis.quoteDate,institutionalDate:flowAnalysis.displayDate,source:chipSource,status:flowAnalysis.status,attempts:chipAttempts},chips,chipDetail,per,revenue:revenues,company:company?{name:company['公司名稱'],business:company['主要經營業務'],date:company['出表日期']}:null,news,newsStatuses,source,fetchedAt:new Date().toISOString(),cacheStatus:'refreshed',warnings:result.map((r,i)=>r.status==='rejected'?['FinMind 行情','公司分類','法人籌碼','估值','月營收','公司簡介','證交所估值','證交所營收','融資融券','外資持股','借券成交','除權息／公司行動'][i]:null).filter(Boolean)};if(cache.size>100)cache.delete(cache.keys().next().value!);cache.set(id,{time:Date.now(),data});await writeSnapshot(`stock:${id}`,data,flowAnalysis.quoteDate);return Response.json(data,{headers:{'Cache-Control':force?'no-store':'public, max-age=30, stale-while-revalidate=300'}});
}
export async function POST(req:Request){try{return await stockData(req)}catch(e){console.error('Stock analysis failed',e);return Response.json({error:e instanceof Error?e.message:'行情資料暫時無法完成分析，請稍後再試。'},{status:503,headers:{'Cache-Control':'no-store'}})}}
export async function GET(req:Request){const u=new URL(req.url),id=u.searchParams.get('id')||'';if(u.searchParams.get('history')==='1'&&/^\d{4,6}$/.test(id)){try{return Response.json(await historyView(id,u.searchParams.get('refresh')==='1',fm),{headers:{'Cache-Control':'no-store'}})}catch(e){return Response.json({error:e instanceof Error?e.message:'歷史資料取得失敗'},{status:503})}}return Response.json({error:'請從網站搜尋列送出分析。'},{status:405,headers:{Allow:'POST','Cache-Control':'no-store'}})}
