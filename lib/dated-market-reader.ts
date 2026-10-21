// Source-only fixed-date reference reader. SELECT / bounded official GET only.
// No migrations, Writer, private token forwarding or background work.
// @ts-expect-error Hosting supplies this runtime; baseline has no generated types.
import {env} from 'cloudflare:workers';
import contractJson from './data/twse-dated-reference-contract.json';
import {readSnapshot} from './server-snapshot';
import {remoteSha,type RemotePublication} from './remote-market-reader';
import {parsedOfficialDay,verifiedReferenceRows,type DatedContract,type DatedReferences} from './dated-market-enrichment';
const contract=contractJson as DatedContract;
export const DATED_REFERENCE_URL='https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20261019&type=ALLBUT0999&response=json';
let cached:{value:DatedReferences;until:number}|null=null,pending:Promise<DatedReferences|null>|null=null,nextAttemptAt=0;
export function datedReadsEnabled(){return (env as any).MARKET_TWSE_DATED_READS_ENABLED==='1';}
export async function readDatedReferences(publication:RemotePublication):Promise<DatedReferences|null>{
 if(!datedReadsEnabled())return null;
 if(publication.date!==contract.date||publication.rootHash!==contract.remoteRoot)throw Error('DATED_REMOTE_ROOT_MISMATCH');
 if(cached&&Date.now()<cached.until)return cached.value;if(Date.now()<nextAttemptAt)return null;if(pending)return pending;
 const task=(async()=>{
  const stored=await readSnapshot<any>('official-price-day:TWSE:2026-10-19');
  if(stored?.dataDate===contract.previousDate&&Array.isArray(stored.data?.rows))try{
   const value=await verifiedReferenceRows(stored.data.rows,contract,'stored');cached={value,until:Date.now()+15*60_000};console.info(JSON.stringify({event:'dated_reference_verified',date:contract.previousDate,count:value.rows.size,source:'stored'}));return value;
  }catch{console.warn(JSON.stringify({event:'dated_reference_stored_rejected',errorCode:'DATED_STORED_REFERENCE_INVALID'}));}
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),2500);let response:Response|undefined;
  try{
   response=await fetch(DATED_REFERENCE_URL,{method:'GET',redirect:'manual',signal:controller.signal,headers:{accept:'application/json'}});
   if(!response.ok)throw Error('DATED_OFFICIAL_HTTP_'+response.status);
   if(!/application\/json/i.test(response.headers.get('content-type')||''))throw Error('DATED_OFFICIAL_CONTENT_TYPE_INVALID');
   const reader=response.body?.getReader();if(!reader)throw Error('DATED_OFFICIAL_BODY_MISSING');const chunks:Uint8Array[]=[];let size=0;
   try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1_000_000)throw Error('DATED_OFFICIAL_BYTE_LIMIT');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
   const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
   const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);if(await remoteSha(text)!==contract.previousPayloadSha256)throw Error('DATED_OFFICIAL_PAYLOAD_HASH_INVALID');
   const rows=[...parsedOfficialDay(JSON.parse(text),contract.previousDate).values()],value=await verifiedReferenceRows(rows,contract,'official-http');
   if(controller.signal.aborted)throw Error('DATED_OFFICIAL_TIMEOUT');cached={value,until:Date.now()+15*60_000};console.info(JSON.stringify({event:'dated_reference_verified',date:contract.previousDate,count:value.rows.size,source:'official-http',httpStatus:200,payloadSha256:contract.previousPayloadSha256}));return value;
  }catch(error){if(controller.signal.aborted)throw Error('DATED_OFFICIAL_TIMEOUT');if(error instanceof TypeError)throw Error('DATED_OFFICIAL_NETWORK_ERROR');throw error;}finally{clearTimeout(timer);await response?.body?.cancel().catch(()=>{});}
 })().catch(error=>{nextAttemptAt=Date.now()+5*60_000;const code=error instanceof Error&&/^DATED_[A-Z0-9_]+$/.test(error.message)?error.message:'DATED_REFERENCE_UNAVAILABLE';console.warn(JSON.stringify({event:'dated_reference_unavailable',errorCode:code,autoRetry:false}));return null;}).finally(()=>{if(pending===task)pending=null;});pending=task;return task;
}
