import {bytes,canonical,HttpError,sha256} from './format';
import {checkDate} from './twse';
import type {Env} from './types';
/** Only immutable published raw daily bars. No member/Writer access. */
export async function publishedStockHistory(env:Env,url:URL){
 const symbol=url.searchParams.get('symbol')||'',from=url.searchParams.get('from')||'',through=url.searchParams.get('through')||'';
 if(!/^\d{4,6}$/.test(symbol))throw new HttpError(400,'SYMBOL_INVALID');checkDate(from);checkDate(through);
 if(from>through||Date.parse(through)-Date.parse(from)>60*86400000)throw new HttpError(400,'HISTORY_RANGE_LIMIT');
 const result=await env.MARKET_DB.prepare("SELECT q.payload,q.sha256,v.trade_date,v.id,v.root_hash FROM quotes q JOIN publications p ON p.version_id=q.version_id JOIN quote_versions v ON v.id=p.version_id WHERE q.symbol=? AND p.provenance='official' AND v.status='published' AND p.trade_date>=? AND p.trade_date<=? ORDER BY p.trade_date LIMIT 41").bind(symbol,from,through).all<any>();
 if(result.results.length>40)throw new HttpError(413,'HISTORY_ROW_LIMIT');
 const records=[];for(const r of result.results){if(await sha256(r.payload)!==r.sha256)throw new HttpError(503,'HISTORY_ROW_HASH_INVALID');const row=JSON.parse(r.payload);if(row.symbol!==symbol||row.market!=='上市'||row.tradeDate!==r.trade_date)throw new HttpError(503,'HISTORY_IDENTITY_INVALID');records.push({row,sha256:r.sha256,generation:r.id,rootHash:r.root_hash});}
 return {protocol:'stock-lens-published-history-v1',market:'TWSE',symbol,from,through,records,recordCount:records.length};
}
export async function signedHistoryResponse(data:unknown,request:Request,env:Env){
 const text=canonical(data);if(bytes(text).length>160000)throw new HttpError(413,'HISTORY_BYTES_LIMIT');
 const key=await crypto.subtle.importKey('raw',bytes(env.READER_KEY!),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signature=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,bytes('stock-lens-published-history-v1\n'+request.headers.get('x-nonce')+'\n'+text))),v=>v.toString(16).padStart(2,'0')).join('');
 return new Response(text,{headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-history-signature':signature}});
}
