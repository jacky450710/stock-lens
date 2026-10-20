import {withLockedApi} from '@/lib/locked-request-access';
import {completeOfficialPrices} from '@/lib/official-daily';
import {officialPriceHistory} from '@/lib/official-price-history';
import {detailSnapshot,refreshDetail,persistedHistory} from '@/lib/v2-data';
import {locked} from '@/lib/site-mode';
import {requestMarketJSON,UpstreamRequestError} from '@/lib/upstream-data';
import {env} from 'cloudflare:workers';
import {analyze,Bar} from '@/lib/analysis';
import {analyzeFlow,hasCompleteChips} from '@/lib/flow-analysis';
import {stockNews} from '@/lib/stock-news';
import {marketSourceProxy} from '@/lib/market-source-proxy';
import stockCatalog from '@/lib/data/stocks.json';
import {parseTpex,parseTwseT86,toChipRows} from '@/lib/institutional';
import {summarizeChipDetail} from '@/lib/chip-detail';
import {readSnapshot,writeSnapshot,snapshotKeys} from '@/lib/server-snapshot';
import {adjustmentActions} from '@/lib/timeframes';
import {canonicalFromStock} from '@/lib/institutional-canonical';
import {attachReadyInstitutional,readInstitutionalStock} from '@/lib/institutional-reader';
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
async function mergedPublishedPrices(base:any){
 const source=base.market==='上櫃'?'TPEx':'TWSE',prefix='official-price-day:'+source+':',last=base.bars?.at(-1)?.date||'';
 const keys=(await snapshotKeys(prefix,1000)).filter(k=>k.slice(prefix.length)>last).sort(),added:any[]=[];
 for(const key of keys){const snap=await readSnapshot<any>(key);const row=snap?.data?.rows?.find((r:any)=>r.symbol===base.id);if(row){if(row.previousOfficialRecord)added.push({...row.previousOfficialRecord,date:row.previousOfficialRecord.tradeDate});added.push({...row,date:row.tradeDate});}}
 if(!added.length)return base;
 const bars=canonicalDaily([...base.bars,...added],base.id,base.market,base.source);
 const merged={...base,bars,analysis:analyze(bars,base.id),priceDataDate:bars.at(-1)?.date,latestCompletedDailyBarDate:bars.at(-1)?.date,source:added.at(-1).source,checkedAt:new Date().toISOString(),needsRevalidation:false};
 try{await writeSnapshot('stock:'+base.id,merged,merged.priceDataDate||null);return merged;}catch{return {...base,rawPriceStale:true,needsRevalidation:true};}
}
async function stockData(req:Request){const url=new URL(req.url),id=url.searchParams.get('id')||'',force=url.searchParams.get('refresh')==='1',background=url.searchParams.get('background')==='1';if(!/^\d{4,6}$/.test(id))return Response.json({error:'請輸入 4–6 位台股代號，例如 2383、2330 或 0050。'},{status:400});const hit=cache.get(id);if(!force&&!background&&hit&&Date.now()-hit.time<300000){const merged=await mergedPublishedPrices(hit.data);return Response.json({...merged,cacheStatus:'memory',needsRevalidation:Date.now()-hit.time>60000},{headers:{'Cache-Control':'public, max-age=30, stale-while-revalidate=300'}});}if(!force&&!background){const stored=await readSnapshot<any>(`stock:${id}`);if(stored?.data?.bars?.length){cache.set(id,{time:stored.updatedAt,data:stored.data});const merged=await mergedPublishedPrices(stored.data);return Response.json({...merged,cacheStatus:'snapshot',needsRevalidation:stored.data.dailyVersion!==DAILY_VERSION||Date.now()-stored.updatedAt>60000,snapshotUpdatedAt:new Date(stored.updatedAt).toISOString()},{headers:{'Cache-Control':'public, max-age=30, stale-while-revalidate=300'}})}}
 const market=(stockCatalog as any).stocks?.find((x:any)=>x.id===id)?.market||'';
 const start=new Date(Date.now()-400*86400000).toISOString().slice(0,10),short=new Date(Date.now()-45*86400000).toISOString().slice(0,10);
 const result=await Promise.allSettled([fm('TaiwanStockPrice',id,start),...Array.from({length:11},()=>Promise.resolve([]))]);
 const val=(i:number):any[]=>result[i].status==='fulfilled'?(result[i] as PromiseFulfilledResult<any>).value:[];
 const oldBase=(await readSnapshot<any>(`stock:${id}`))?.data;
 let bars:(Bar & Partial<DailyRecord>)[]=val(0).map(x=>({symbol:String(x.stock_id||id),date:x.date,open:x.open,high:x.max,low:x.min,close:x.close,volume:x.Trading_Volume,previousClose:Number.isFinite(x.spread)?x.close-x.spread:null,turnoverValue:Number.isFinite(x.Trading_money)?x.Trading_money:null}));let source='FinMind 日成交資料';let name=val(1).filter(x=>x.stock_id===id).sort((a,b)=>b.date.localeCompare(a.date))[0];
 if(bars.length<60){for(const market of ['TW','TWO']){try{let j;try{j=await json(`https://query1.finance.yahoo.com/v8/finance/chart/${id}.${market}?range=1y&interval=1d`)}catch{j=await marketSourceProxy({kind:'yahoo',id,market})}const r=j.chart.result[0],q=r.indicators.quote[0];if(r.meta?.symbol!==`${id}.${market}`)throw Error('PRICE_SYMBOL_MISMATCH');bars=r.timestamp.map((t:number,i:number)=>({date:new Date(t*1000).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}),open:q.open[i],high:q.high[i],low:q.low[i],close:q.close[i],volume:q.volume[i]}));source='Yahoo Finance 日線（備援通道，可能延遲）';name=name||{stock_name:r.meta.shortName||r.meta.longName||id,industry_category:'產業資料未取得'};break}catch{}}}
 if(bars.length<60){try{const official=await officialPriceHistory(id,market);if(official.length>=60){bars=official;source=market==='上櫃'?'TPEx 官方月成交行情':'TWSE 官方月成交行情'}}catch{}}
 bars=bars.map(b=>({...b,source:b.source||source}));
 const dailyWarnings:string[]=[];
 // The analysis series must use the same official latest-close record as the ranking pipeline.
 try{let official:any=null;if(market==='上櫃'){official=parseTpexDaily(await json('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes')).filter(r=>r.symbol===id&&r.open!==null&&r.high!==null&&r.low!==null&&r.close!==null&&r.volume!==null).sort((a,b)=>b.tradeDate.localeCompare(a.tradeDate))[0]||null}else{const latest=await latestValidTradingDay(twseDaily,(rows,date)=>rows.some(r=>r.symbol===id&&r.tradeDate===date&&r.open!==null&&r.high!==null&&r.low!==null&&r.close!==null&&r.volume!==null));official=latest.data.find(r=>r.symbol===id)||null}if(official){official=(await completeOfficialPrices([official],market))[0];}if(official?.previousOfficialRecord){const p=official.previousOfficialRecord;bars=[...bars.filter(b=>b.date!==p.tradeDate),{...p,date:p.tradeDate}]}if(official){bars=[...bars.filter(b=>b.date!==official.tradeDate),{date:official.tradeDate,open:official.open,high:official.high,low:official.low,close:official.close,volume:official.volume,previousClose:official.previousClose,previousTradeDate:official.previousTradeDate,turnoverValue:official.turnoverValue,source:official.source}];source=`${official.source}（最新有效日）`}}catch(e){dailyWarnings.push(e instanceof Error?e.message:'官方日線更新失敗')}
 bars=canonicalDaily([...(oldBase?.bars||[]).map((b:any)=>({...b,source:oldBase.dailyVersion===DAILY_VERSION||b.date===oldBase.bars.at(-1)?.date?b.source||'歷史行情快照':'歷史行情快照'})),...bars.map(b=>({...b,source:b.source||source}))],id,market,source);
 const priceDataDate=bars.at(-1)?.date;
 if(bars.length<60){const old=(await readSnapshot<any>(`stock:${id}`))?.data;if(old?.bars?.length)return Response.json({...old,rawPriceStale:true,cacheStatus:'stale-snapshot',warnings:[...(old.warnings||[]),'行情來源暫時失敗，保留最近有效行情及原資料日期']},{headers:{'Cache-Control':'no-store'}})}
 if(bars.length<60)return Response.json({error:'未取得足夠的歷史行情。可能是股號不存在、上市未滿 60 日，或資料來源限制連線。請稍後重試。'},{status:503});
 const news:any[]=[],newsStatuses:string[]=['背景載入'];

 const company=val(5).find(x=>x['公司代號']===id);
 const ready=await readInstitutionalStock(id).catch(()=>({days:[],source:'法人快照暫時無法取得',anomaly:null})),chips:any[]=[],chipSource=ready.source,chipAttempts:string[]=['shared canonical snapshot'];

 const roc=(s:string)=>s&&s.length===7?`${Number(s.slice(0,3))+1911}-${s.slice(3,5)}-${s.slice(5)}`:s;
 const pv=val(6).find(x=>x.Code===id),rv=val(7).find(x=>x['公司代號']===id);const per=val(3).at(-1)||(pv?{date:roc(pv.Date),PER:Number(pv.PEratio)||null,PBR:Number(pv.PBratio)||null,dividend_yield:Number(pv.DividendYield)||null}:null);
 const revenues=val(4).sort((a,b)=>a.date.localeCompare(b.date)).slice(-14);if(!revenues.length&&rv)revenues.push({date:roc(rv['出表日期']),revenue:Number(rv['營業收入-當月營收'])*1000,revenue_year:Number(rv['資料年月'].slice(0,3))+1911,revenue_month:Number(rv['資料年月'].slice(3)),yoy:Number(rv['營業收入-去年同月增減(%)']),mom:Number(rv['營業收入-上月比較增減(%)']),note:rv['備註']});
 const chipDetail=summarizeChipDetail(val(8),val(9),val(10));
 const flowAnalysis=analyzeFlow(bars,chips,chipSource,new Date(),ready.days),actions=adjustmentActions(val(11));
 const anomaly=ready.anomaly;
 const data={id,secondaryPending:true,dailyVersion:DAILY_VERSION,needsRevalidation:false,priceDataDate,latestCompletedDailyBarDate:priceDataDate,checkedAt:new Date().toISOString(),dailyWarnings,market:market||'市場別未判定',name:company?.['公司簡稱']||name?.stock_name||stockCatalog.stocks.find(s=>s.id===id)?.name||id,industry:rv?.['產業別']||name?.industry_category||'產業資料未取得',bars,adjustmentActions:actions,analysis:analyze(bars,id),flowAnalysis,institutionalDataDate:flowAnalysis.displayDate,institutionalAnomaly:anomaly,chipDiagnostics:{quoteDate:flowAnalysis.quoteDate,institutionalDate:flowAnalysis.displayDate,source:chipSource,status:flowAnalysis.status,attempts:chipAttempts},chips,chipDetail,per,revenue:revenues,company:company?{name:company['公司名稱'],business:company['主要經營業務'],date:company['出表日期']}:null,news,newsStatuses,source,fetchedAt:new Date().toISOString(),cacheStatus:'refreshed',warnings:result.map((r,i)=>r.status==='rejected'?['FinMind 行情','公司分類','法人籌碼','估值','月營收','公司簡介','證交所估值','證交所營收','融資融券','外資持股','借券成交','除權息／公司行動'][i]:null).filter(Boolean)};if(cache.size>100)cache.delete(cache.keys().next().value!);try{await writeSnapshot(`stock:${id}`,data,priceDataDate||null)}catch(e){if(oldBase?.bars?.length)return Response.json({...oldBase,rawPriceStale:true,needsRevalidation:true},{headers:{'Cache-Control':'no-store'}});throw e};cache.set(id,{time:Date.now(),data});return Response.json(data,{headers:{'Cache-Control':force?'no-store':'public, max-age=30, stale-while-revalidate=300'}});
}
async function stockFailure(e:unknown){
 if(locked()){const m=await import('@/lib/membership');if(e instanceof m.AccessError)return m.failure(e)}
 console.error('stock_data_failed',e instanceof Error?e.name:'unknown');
 return Response.json({error:'行情資料暫時無法取得，請稍後重試。',status:'DATA_UNAVAILABLE'},{status:503,headers:{'Cache-Control':'no-store'}});
}
async function POSTImpl(req:Request){
 try{
 const u=new URL(req.url),id=u.searchParams.get('id')||'';
 if(!/^\d{4,6}$/.test(id))return Response.json({error:'INVALID_SYMBOL'},{status:400});
 const refreshingDetail=u.searchParams.get('detailRefresh')==='1';
 const membership=locked()?await import('@/lib/membership'):null;
 const member=membership?(refreshingDetail?await membership!.canReadStock(req,id,(await readSnapshot<any>(`stock:${id}`))?.data?.bars?.at(-1)?.date||null):await membership!.startAnalysis(req,id,(await readSnapshot<any>(`stock:${id}`))?.data?.bars?.at(-1)?.date||null)):null;
 let response:Response;
 if(u.searchParams.get('detailRefresh')==='1'){
  const stored=(await readSnapshot<any>(`stock:${id}`))?.data;
  if(!stored?.bars?.length)return Response.json({error:'RAW_PRICE_UNAVAILABLE'},{status:503});
  if(member)await membership!.canReadStock(req,id,stored.bars.at(-1).date);
  await refreshDetail(stored);response=Response.json(stored);
 }else response=await stockData(req);
 if(!response.ok)return response;
 let data=await response.json();
 try{data=await attachReadyInstitutional(data)}catch{data={...data,anomalyStatus:'REQUEST_FAILED'}}
 data=await detailSnapshot(data);
 if(member){if(!data.bars?.length||!data.analysis)throw new membership!.AccessError('行情分析未完成，未扣除試用次數',503);await membership!.finishAnalysis(member.id,id,data.bars.at(-1).date,req)}
 return Response.json(data,{headers:{'Cache-Control':locked()?'private, no-store':'no-store'}});
 }catch(e){return stockFailure(e)}
}
async function GETImpl(req:Request){
 const u=new URL(req.url),id=u.searchParams.get('id')||'';
 if(!/^\d{4,6}$/.test(id))return Response.json({error:'INVALID_SYMBOL'},{status:400});
 try{
  const stored=(await readSnapshot<any>(`stock:${id}`))?.data;
  const membership=locked()?await import('@/lib/membership'):null;
  if(membership)await membership.canReadStock(req,id,stored?.bars?.at(-1)?.date||null);
  if(u.searchParams.get('history')==='1')return Response.json(await persistedHistory(id,u.searchParams.get('adjusted')==='1'||u.searchParams.get('refresh')==='1'),{headers:{'Cache-Control':'no-store'}});
  if(u.searchParams.get('secondary')==='1')return Response.json(await detailSnapshot(stored||{id,market:stockCatalog.stocks.find(s=>s.id===id)?.market},{sharedRead:true}),{headers:{'Cache-Control':'no-store'}});
  return Response.json({error:'請從網站搜尋列送出分析。'},{status:405,headers:{Allow:'POST'}});
 }catch(e){return stockFailure(e)}
}

export const GET=withLockedApi(GETImpl);
export const POST=withLockedApi(POSTImpl);
