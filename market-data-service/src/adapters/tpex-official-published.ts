// Reused from PR #9; bounded stream helper is the existing service helper.
import {boundedText} from '../format';
import {parseTpexPublishedCsv,tpexCsvRecords} from './tpex-published-csv';
import {disclosureDate} from '../../../lib/fundamental-normalization';
// Exact public downloads linked by government datasets 11370 and 11856.
// Latest published files, NOT a historical date-query contract. Never relabel.
export const TPEX_PUBLISHED_PRICE='https://www.tpex.org.tw/web/stock/aftertrading/DAILY_CLOSE_quotes/stk_quote_result.php?l=zh-tw&o=data';
export const TPEX_PUBLISHED_INSTITUTIONAL='https://www.tpex.org.tw/web/stock/3insti/DAILY_TradE/3itrade_hedge_result.php?l=zh-tw&o=data&se=EW&t=D';
// Government dataset 11371: regular-session daily close; distinct from all-session quotes.
export const TPEX_PUBLISHED_REGULAR_CLOSE='https://www.tpex.org.tw/web/stock/aftertrading/otc_quotes_no1430/stk_wn1430_result.php?l=zh-tw&o=data&se=EW';
export async function publishedTpexCsvReport(kind:'price'|'institutional'){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 let source=kind==='price'?TPEX_PUBLISHED_PRICE:TPEX_PUBLISHED_INSTITUTIONAL;
 let r:Response|undefined;
 try{
 const read=()=>fetch(source,{redirect:'manual' as const,headers:{Accept:'text/csv','User-Agent':'StockLensV2/2.0'},signal:controller.signal});
 r=await read();
 // Never follow an arbitrary redirect or bypass 401/403/429. One distinct public,
 // documented regular-session file is allowed only for the known obsolete error route.
 if(kind==='price'&&r.status===302){
  let target:URL|null=null;try{target=new URL(r.headers.get('location')||'',source);}catch{}
  if(target?.origin==='https://www.tpex.org.tw'&&target.pathname==='/errors'&&!target.search&&!target.hash){await r.body?.cancel();source=TPEX_PUBLISHED_REGULAR_CLOSE;r=await read();}
 }
 if(!r.ok)throw Error('TPEX_PUBLISHED_HTTP_'+r.status);
 if(!/(?:text|application)\/(?:csv|x-csv|octet-stream)|text\/plain/i.test(r.headers.get('content-type')||''))throw Error('TPEX_PUBLISHED_CONTENT_TYPE_INVALID');
 const text=await boundedText(r.body,2_000_000);if(/<\s*(?:!doctype|html|script|body)\b/i.test(text))throw Error('TPEX_PUBLISHED_HTML');
 return {text,source,session:source===TPEX_PUBLISHED_REGULAR_CLOSE?'regular-close':'all-session'};
 }catch(e){if(controller.signal.aborted)throw Error('TPEX_TIMEOUT');if(e instanceof DOMException&&['TimeoutError','AbortError'].includes(e.name))throw Error('TPEX_TIMEOUT');if(e instanceof TypeError)throw Error('TPEX_NETWORK_ERROR');throw e;}finally{clearTimeout(timer);await r?.body?.cancel().catch(()=>{});}
}
export function publishedTpexPrices(text:string,date:string){
 const rows=parseTpexPublishedCsv(text);if(!rows.length)throw Error('TPEX_PUBLISHED_EMPTY');
 if(rows.some(r=>r.tradeDate!==date))throw Error('TPEX_PUBLISHED_DATE_UNAVAILABLE');
 return rows;
}
export function publishedTpexInstitutional(text:string,date:string){
 const records=tpexCsvRecords(text),index=records.findIndex(r=>r.some(v=>v.replace(/^\uFEFF/,'').trim()==='資料日期')&&r.includes('代號'));
 if(index<0)throw Error('TPEX_PUBLISHED_FIELDS_UNVERIFIED');
 const headers=records[index].map(v=>v.replace(/^\uFEFF/,'').trim()),dateIndex=headers.indexOf('資料日期');
 const fields=headers.filter((_,i)=>i!==dateIndex);
 const groups=['外資及陸資不含外資自營商','外資自營商','外資及陸資','投信','自營商自行買賣','自營商避險','自營商'];
 const expected=['代號','名稱',...groups.flatMap(g=>['買進股數','賣出股數','買賣超股數'].map(k=>g+k)),'三大法人買賣超股數合計'];
 const label=(s:string)=>s.replace(/[\s()（）:：-]/g,'');
 if(fields.length!==24||fields.some((f,i)=>label(f)!==label(expected[i])))throw Error('TPEX_PUBLISHED_FIELDS_UNVERIFIED');
 const rows=records.slice(index+1).filter(r=>r.length===headers.length&&/^\d{4,6}$/.test(r[headers.indexOf('代號')]?.trim()||''));
 if(!rows.length)throw Error('TPEX_PUBLISHED_EMPTY');
 if(rows.some(r=>disclosureDate(r[dateIndex])!==date))throw Error('TPEX_PUBLISHED_DATE_UNAVAILABLE');
 return {stat:'ok',date:date.replaceAll('-',''),_publishedCsvSource:TPEX_PUBLISHED_INSTITUTIONAL,tables:[{fields,data:rows.map(r=>r.filter((_,i)=>i!==dateIndex)),totalCount:rows.length}]};
}

export async function publishedTpexCsv(kind:'price'|'institutional'){return (await publishedTpexCsvReport(kind)).text;}
