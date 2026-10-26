// Existing Sites D1 publications only. No provider, Writer, membership or remote credentials.
// @ts-expect-error Host supplies Workers bindings.
import {env} from 'cloudflare:workers';
import {readSnapshot} from './server-snapshot';
import catalog from './data/stocks.json';
import {assertSnapshotIntegrity,priceIntegrity,validDate,latestCompletedDate} from './data-integrity';
import {assertPublication} from './publication-gate';
import {analyze} from './analysis';
import {institutionalFlowView} from './remote-institutional-reader';
import {validateDataset} from './dataset-validation';
import {remoteSha} from './remote-market-reader';
import {nativePublicationVersions,verifyNativePublication} from './native-publication';
async function metadata(prefix:string){const db=(env as any).DB;if(!db)return [];return (await db.prepare('SELECT key,data_date,updated_at FROM data_snapshots WHERE key>=? AND key<? ORDER BY data_date DESC LIMIT 3').bind(prefix,prefix+'\uffff').all()).results||[];}
export async function nativeMarketDate(market:'TWSE'|'TPEx'){if(market==='TWSE'){const p=(await nativePublicationVersions('price:TWSE')).find(p=>p.dataset==='price:TWSE');if(p)return p.tradeDate;}const rows=await metadata('official-price-day:'+market+':');return rows.find((r:any)=>validDate(r.data_date)&&r.data_date<=latestCompletedDate())?.data_date||null;}
export async function nativeDay(market:'TWSE'|'TPEx',date:string){
 const key='official-price-day:'+market+':'+date,stored=await readSnapshot<any>(key,true);if(!stored||stored.dataDate!==date||stored.data.tradeDate!==date||stored.data.market!==(market==='TWSE'?'上市':'上櫃')||!Array.isArray(stored.data.rows)||stored.data.rows.length>3000)throw Error('NATIVE_PUBLICATION_INVALID');
 assertSnapshotIntegrity(key,stored.data,date,null);assertPublication(key,stored.data,date,null);if(stored.data.publication)await verifyNativePublication(key,stored.data,date);return stored;
}
export async function nativeQuoteAfter(symbol:string,after:string){
 const stock=catalog.stocks.find(s=>s.id===symbol);if(!stock)return null;const market=stock.market==='上櫃'?'TPEx':'TWSE',date=await nativeMarketDate(market);if(!date||date<=after)return null;
 const stored=await nativeDay(market,date),row=stored.data.rows.find((r:any)=>r.symbol===symbol);if(!row)return null;
 const r=priceIntegrity(row,{symbol,market:stock.market,tradeDate:date});
 return {id:symbol,market:stock.market,price:r.close,open:r.open,high:r.high,low:r.low,volume:r.volume,turnoverValue:r.turnoverValue,previous:r.previousClose,previousTradeDate:r.previousTradeDate,change:r.change,changePct:r.changePercent,changePercent:r.changePercent,changeUnavailable:r.changeUnavailable,tradeDate:date,time:date+'T14:30:00+08:00',fetchedAt:new Date(stored.updatedAt).toISOString(),quoteType:'official-daily',canonical:true,source:r.source,publication:{...stored.data.publication,protocol:'sites-published-day-v1',date,recordCount:stored.data.rows.length,completeness:stored.data.completeness||'partial',generation:await remoteSha(stored.generation),verified:true}};
}
export async function nativeInstitutionalStock(symbol:string){
 const stock=catalog.stocks.find(s=>s.id===symbol);if(stock?.market!=='上市')return null;
 const publication=(await nativePublicationVersions('institutional:TWSE'))[0];if(!publication)return null;
 const key='institutional-history:market:TWSE:'+publication.tradeDate,stored=await readSnapshot<any>(key,true);
 if(!stored)throw Error('NATIVE_PUBLICATION_MISSING');
 await verifyNativePublication(key,stored.data,publication.tradeDate,publication);
 const row=stored.data.rows.find((r:any)=>r.id===symbol);return row?{row,publication}:null;
}
/** A quote never becomes a new bar. All intervening sessions require stored days/closures. */
export async function nativeHistory(data:any,quote:any){
 const after=data.bars?.at(-1)?.date;if(!after||after>=quote.tradeDate)return data;
 if(Date.parse(quote.tradeDate)-Date.parse(after)>14*86400000)throw Error('NATIVE_HISTORY_BOUNDED_BACKFILL_REQUIRED');
 const market=data.market==='上櫃'?'TPEx':'TWSE',bars=[...data.bars];
 for(let at=Date.parse(after+'T00:00:00Z')+86400000;at<=Date.parse(quote.tradeDate+'T00:00:00Z');at+=86400000){
  const date=new Date(at).toISOString().slice(0,10);if([0,6].includes(new Date(at).getUTCDay()))continue;
  const raw=await readSnapshot<any>('official-price-day:'+market+':'+date,true);
  if(!raw){const closure=(await readSnapshot<any>('verified-market-closure:'+market+':'+date,true))?.data;if(closure?.date===date&&closure.market===market&&closure.status==='official-no-session')continue;throw Error('NATIVE_HISTORY_GAP');}
  const saved=await nativeDay(market,date),row=saved.data.rows.find((r:any)=>r.symbol===data.id);if(!row)throw Error('NATIVE_HISTORY_SYMBOL_MISSING');bars.push({...priceIntegrity(row,{symbol:data.id,market:data.market,tradeDate:date}),date});
 }
 const last=bars.at(-1);if(last.date!==quote.tradeDate||['open','high','low','volume'].some(k=>last[k]!==quote[k])||last.close!==quote.price)throw Error('NATIVE_HISTORY_QUOTE_CONFLICT');
 const analysis=analyze(bars,data.id);return {...data,bars,analysis,priceDataDate:quote.tradeDate,technicalDataDate:quote.tradeDate,historyReadError:null,remoteReadError:null,rawPriceStale:false,historyReadThrough:{verified:true,to:quote.tradeDate,storedThrough:after,persistence:'response-only'},datasets:{...data.datasets,rawPrice:{...data.datasets.rawPrice,value:bars,dataDate:quote.tradeDate,validation:validateDataset('rawPrice',bars,{symbol:data.id,market:data.market})},technical:{...data.datasets.technical,value:analysis,dataDate:quote.tradeDate}}};
}
export async function nativeInstitutionalView(saved:any,markets:readonly ('TWSE'|'TPEx')[]=['TWSE','TPEx']){
 let view=saved;
 for(const market of markets){
  const published=market==='TWSE'?(await nativePublicationVersions('institutional:TWSE')).find(p=>p.dataset==='institutional:TWSE'):null;const meta=published?{key:'institutional-history:market:TWSE:'+published.tradeDate,data_date:published.tradeDate,updated_at:published.publishedAt}:(await metadata('institutional-history:market:'+market+':'))[0];if(!meta||!validDate(meta.data_date))continue;
  const day=(await readSnapshot<any>(meta.key,true))?.data;
  if(!day||day.status!=='READY'||day.tradeDate!==meta.data_date||day.market!==market||!validateDataset('institutional',day).valid)continue;
  if(day.publication)await verifyNativePublication(meta.key,day,meta.data_date);
  let prices:any=null;try{const p=await nativeDay(market,meta.data_date);prices={date:meta.data_date,rows:p.data.rows};}catch{}
  view=institutionalFlowView(view,{dataset:market+':institutional',date:meta.data_date,generation:await remoteSha(meta.key+':'+meta.updated_at),rootHash:await remoteSha(JSON.stringify(day.rows)),recordCount:day.rows.length,rows:day.rows,completeness:'partial'} as any,prices);
 }
 return view;
}
