import {analyze,Bar} from '@/lib/analysis';
import {analyzeFlow,hasCompleteChips} from '@/lib/flow-analysis';
import {stockNews} from '@/lib/stock-news';
import {marketSourceProxy} from '@/lib/market-source-proxy';
import stockCatalog from '@/lib/data/stocks.json';
import {parseTpex,parseTwseT86,toChipRows} from '@/lib/institutional';
import {summarizeChipDetail} from '@/lib/chip-detail';
const cache=new Map<string,{time:number,data:unknown}>();
const sourceHeaders={'Accept':'application/json,text/plain,*/*','Accept-Language':'zh-TW,zh;q=0.9','User-Agent':'Mozilla/5.0 (compatible; StockLens/1.0)','Referer':'https://www.twse.com.tw/'};
async function json(url:string){const r=await fetch(url,{headers:sourceHeaders,signal:AbortSignal.timeout(18000)});if(!r.ok)throw Error(`資料來源回應 ${r.status}`);return r.json()}
async function fm(dataset:string,id:string,start:string){const u=new URL('https://api.finmindtrade.com/api/v4/data');u.search=new URLSearchParams({dataset,...(id?{data_id:id}:{}),...(start?{start_date:start}:{})}).toString();const j=await json(u.href);if(j.status!==200||!Array.isArray(j.data))throw Error(j.msg||'資料暫時無法取得');return j.data}
async function stockData(req:Request){const url=new URL(req.url),id=url.searchParams.get('id')||'',force=url.searchParams.get('refresh')==='1';if(!/^\d{4,6}$/.test(id))return Response.json({error:'請輸入 4–6 位台股代號，例如 2383、2330 或 0050。'},{status:400});const hit=cache.get(id);if(!force&&hit&&Date.now()-hit.time<300000)return Response.json(hit.data,{headers:{'Cache-Control':'no-store'}});
 const market=(stockCatalog as any).stocks?.find((x:any)=>x.id===id)?.market||'';
 const start=new Date(Date.now()-400*86400000).toISOString().slice(0,10),short=new Date(Date.now()-45*86400000).toISOString().slice(0,10);
 const result=await Promise.allSettled([fm('TaiwanStockPrice',id,start),fm('TaiwanStockInfo','',''),fm('TaiwanStockInstitutionalInvestorsBuySell',id,short),fm('TaiwanStockPER',id,short),fm('TaiwanStockMonthRevenue',id,new Date(Date.now()-450*86400000).toISOString().slice(0,10)),json('https://openapi.twse.com.tw/v1/opendata/t187ap03_L'),json('https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL'),json('https://openapi.twse.com.tw/v1/opendata/t187ap05_L'),fm('TaiwanStockMarginPurchaseShortSale',id,short),fm('TaiwanStockShareholding',id,short),fm('TaiwanStockSecuritiesLending',id,short)]);
 const val=(i:number):any[]=>result[i].status==='fulfilled'?(result[i] as PromiseFulfilledResult<any>).value:[];
 let bars:Bar[]=val(0).map(x=>({date:x.date,open:x.open,high:x.max,low:x.min,close:x.close,volume:x.Trading_Volume}));let source='FinMind 日成交資料';let name=val(1).filter(x=>x.stock_id===id).sort((a,b)=>b.date.localeCompare(a.date))[0];
 if(bars.length<60){for(const market of ['TW','TWO']){try{let j;try{j=await json(`https://query1.finance.yahoo.com/v8/finance/chart/${id}.${market}?range=1y&interval=1d`)}catch{j=await marketSourceProxy({kind:'yahoo',id,market})}const r=j.chart.result[0],q=r.indicators.quote[0];bars=r.timestamp.map((t:number,i:number)=>({date:new Date(t*1000).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),open:q.open[i],high:q.high[i],low:q.low[i],close:q.close[i],volume:q.volume[i]}));source='Yahoo Finance 日線（備援通道，可能延遲）';name=name||{stock_name:r.meta.shortName||r.meta.longName||id,industry_category:'產業資料未取得'};break}catch{}}}
 bars=bars.filter(x=>[x.open,x.high,x.low,x.close,x.volume].every(Number.isFinite)&&x.close>0).sort((a,b)=>a.date.localeCompare(b.date));bars=[...new Map(bars.map(x=>[x.date,x])).values()];
 if(bars.length<60)return Response.json({error:'未取得足夠的歷史行情。可能是股號不存在、上市未滿 60 日，或資料來源限制連線。請稍後重試。'},{status:503});
 const {news,statuses:newsStatuses}=await stockNews(id,name?.stock_name||id);

 const company=val(5).find(x=>x['公司代號']===id);let chips=val(2).filter(x=>x.stock_id===id).sort((a,b)=>a.date.localeCompare(b.date));let chipSource=chips.length?'FinMind':'未取得';
 // Repair the latest five closed trading days from the stock's actual market. TWSE and TPEx are independent feeds.
 const missingDates=bars.slice(-5).map(b=>b.date).filter(date=>!hasCompleteChips(chips,date));
 if(market==='上櫃'){
  try{
   const tpexRows=parseTpex(await json('https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading'));
   const latest=tpexRows.find(x=>x.id===id);
   if(latest){const fixed=toChipRows(tpexRows,id);chips=[...chips.filter(x=>x.date!==latest.date),...fixed];chipSource=chipSource==='FinMind'?'FinMind／TPEx OpenAPI 補齊':'TPEx 三大法人 OpenAPI'}
  }catch{}
 }else{
  const repairs=await Promise.allSettled(missingDates.map(async dt=>{
   const j=await json(`https://www.twse.com.tw/rwd/zh/fund/T86?response=json&selectType=ALLBUT0999&date=${dt.replaceAll('-','')}`);
   const normalized=parseTwseT86(j),fixed=toChipRows(normalized,id);
   if(!fixed.length||!normalized.some(x=>x.id===id&&x.date===dt))throw Error('證交所未回傳指定日期個股');
   return {dt,fixed};
  }));
  for(const repair of repairs)if(repair.status==='fulfilled'){chips=[...chips.filter(x=>x.date!==repair.value.dt),...repair.value.fixed];chipSource=chipSource.includes('FinMind')?'FinMind／證交所 T86 補齊':'證交所 T86'}
 }
 // If the quote date is newer than the latest institutional publication, preserve the latest valid institutional date instead of displaying zero or "未取得".
 chips.sort((a,b)=>a.date.localeCompare(b.date));

 const roc=(s:string)=>s&&s.length===7?`${Number(s.slice(0,3))+1911}-${s.slice(3,5)}-${s.slice(5)}`:s;
 const pv=val(6).find(x=>x.Code===id),rv=val(7).find(x=>x['公司代號']===id);const per=val(3).at(-1)||(pv?{date:roc(pv.Date),PER:Number(pv.PEratio)||null,PBR:Number(pv.PBratio)||null,dividend_yield:Number(pv.DividendYield)||null}:null);
 const revenues=val(4).sort((a,b)=>a.date.localeCompare(b.date)).slice(-14);if(!revenues.length&&rv)revenues.push({date:roc(rv['出表日期']),revenue:Number(rv['營業收入-當月營收'])*1000,revenue_year:Number(rv['資料年月'].slice(0,3))+1911,revenue_month:Number(rv['資料年月'].slice(3)),yoy:Number(rv['營業收入-去年同月增減(%)']),mom:Number(rv['營業收入-上月比較增減(%)']),note:rv['備註']});
 const chipDetail=summarizeChipDetail(val(8),val(9),val(10));
 const data={id,market:market||'市場別未判定',name:company?.['公司簡稱']||name?.stock_name||id,industry:rv?.['產業別']||name?.industry_category||'產業資料未取得',bars,analysis:analyze(bars,id),flowAnalysis:analyzeFlow(bars,chips,chipSource),chips,chipDetail,per,revenue:revenues,company:company?{name:company['公司名稱'],business:company['主要經營業務'],date:company['出表日期']}:null,news,newsStatuses,source,fetchedAt:new Date().toISOString(),warnings:result.map((r,i)=>r.status==='rejected'?['FinMind 行情','公司分類','法人籌碼','估值','月營收','公司簡介','證交所估值','證交所營收','融資融券','外資持股','借券成交'][i]:null).filter(Boolean)};if(cache.size>100)cache.delete(cache.keys().next().value!);cache.set(id,{time:Date.now(),data});return Response.json(data,{headers:{'Cache-Control':'no-store'}});
}
export async function POST(req:Request){try{return await stockData(req)}catch(e){console.error('Stock analysis failed',e);return Response.json({error:'行情資料暫時無法完成分析，請稍後再試。'},{status:503,headers:{'Cache-Control':'no-store'}})}}
export async function GET(){return Response.json({error:'請從網站搜尋列送出分析。'},{status:405,headers:{Allow:'POST','Cache-Control':'no-store'}})}
