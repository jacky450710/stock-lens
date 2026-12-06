/** Incremental JSON object-array parser. Keeps only ordinary stock rows; no giant
 * response string or unbounded object graph. Reject malformed/truncated input. */
export async function readOrdinaryMarketArray(response:Response,timeoutMs=4500){
 if(!Number.isFinite(timeoutMs)||timeoutMs<=0||timeoutMs>4500)throw Error('OFFICIAL_ONLINE_DEADLINE_INVALID');
 if(Number(response.headers.get('content-length')||0)>8000000){await response.body?.cancel();throw Error('OFFICIAL_ONLINE_BYTE_LIMIT');}
 const deadline=performance.now()+timeoutMs;
 const reader=response.body?.getReader();if(!reader)throw Error('OFFICIAL_ONLINE_BODY_EMPTY');
 const decoder=new TextDecoder('utf-8',{fatal:true}),rows:any[]=[];let bytes=0,totalRows=0,excludedRows=0,token='',depth=0,quoted=false,escape=false,state:'start'|'value'|'comma'|'done'='start',afterComma=false;
 function consume(text:string){for(const ch of text){
  if(depth){token+=ch;if(token.length>65536)throw Error('OFFICIAL_ONLINE_ROW_BYTE_LIMIT');if(quoted){if(escape)escape=false;else if(ch==='\\')escape=true;else if(ch==='"')quoted=false;}else if(ch==='"')quoted=true;else if(ch==='{'||ch==='[')depth++;else if(ch==='}'||ch===']')depth--;
   if(!depth){const row=JSON.parse(token);totalRows++;if(totalRows>50000)throw Error('OFFICIAL_ONLINE_SOURCE_COUNT_LIMIT');const symbol=String(row.SecuritiesCompanyCode||row.Code||row['證券代號']||'').trim();if(!symbol)throw Error('TPEX_ONLINE_SYMBOL_SCHEMA_UNVERIFIED');if(/^[1-9]\d{3}$/.test(symbol)){rows.push(row);if(rows.length>3000)throw Error('OFFICIAL_ONLINE_COUNT_LIMIT');}else excludedRows++;token='';state='comma';}continue;
  }
  if(/\s/.test(ch))continue;
  if(state==='start'&&ch==='<')throw Error('OFFICIAL_RESPONSE_HTML');
  if(state==='start'&&ch==='['){state='value';continue;}
  if(state==='value'&&ch==='{' ){token=ch;depth=1;afterComma=false;continue;}
  if(state==='value'&&ch===']'&&!afterComma||state==='comma'&&ch===']'){state='done';continue;}
  if(state==='comma'&&ch===','){state='value';afterComma=true;continue;}
  throw Error('OFFICIAL_ONLINE_JSON_ARRAY_INVALID');
 }}
 try{for(;;){let timer:ReturnType<typeof setTimeout>|undefined;let r:ReadableStreamReadResult<Uint8Array>;try{r=await Promise.race([reader.read(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('OFFICIAL_ONLINE_BODY_TIMEOUT')),Math.max(0,deadline-performance.now()));})]);}finally{clearTimeout(timer);}if(r.done)break;bytes+=r.value.byteLength;if(bytes>8000000)throw Error('OFFICIAL_ONLINE_BYTE_LIMIT');consume(decoder.decode(r.value,{stream:true}));}consume(decoder.decode());if(String(state)!=='done'||depth)throw Error('OFFICIAL_ONLINE_JSON_TRUNCATED');}
 catch(e){console.warn(JSON.stringify({event:'official_market_stream_rejected',bytes,totalRows,retainedRows:rows.length,excludedNonOrdinary:excludedRows,errorCode:e instanceof Error&&/^[A-Z0-9_]+$/.test(e.message)?e.message:'OFFICIAL_ONLINE_JSON_INVALID',persisted:false}));throw e;}
 finally{await reader.cancel().catch(()=>{});}
 console.info(JSON.stringify({event:'official_market_stream',bytes,totalRows,retainedRows:rows.length,excludedNonOrdinary:excludedRows,persisted:false}));return {rows,totalRows,excludedRows,bytes};
}
