import {LOCKED_V2_SITE_ID} from './deployment-identity';
import {env} from 'cloudflare:workers';
import hosting from '../.openai/hosting.json';
import {syncSignature,verifySyncBody} from './trusted-market-snapshot';
import {boundedText} from './premium-batch-writer';
import {DIAGNOSTICS} from './writer-diagnostics-protocol';
const path='/api/trusted-stock-data';
const signature=(secret:string,stamp:string,nonce:string,symbol:string,clientId:string=DIAGNOSTICS.lockedId)=>syncSignature(secret,['stock-data-v29',clientId,stamp,nonce,path,symbol].join(':'));
export async function verifyFundamentalReader(req:Request,symbol:string){
 const vars=env as any,stamp=req.headers.get('X-Stock-Lens-Sync-Time')||'',nonce=req.headers.get('X-Stock-Lens-Sync-Nonce')||'';
 if(hosting.project_id!==DIAGNOSTICS.sourceId||vars.PREMIUM_DATA_UPSTREAM||!vars.PREMIUM_DATA_SYNC_KEY||!/^\d{13}$/.test(stamp)||Math.abs(Date.now()-Number(stamp))>60000||!/^[-\w]{16,80}$/.test(nonce))throw Error('TRUSTED_READER_UNAUTHORIZED');
 const expected=await signature(vars.PREMIUM_DATA_SYNC_KEY,stamp,nonce,symbol),provided=req.headers.get('X-Stock-Lens-Sync-Signature')||'';let diff=expected.length^provided.length;for(let i=0;i<expected.length;i++)diff|=expected.charCodeAt(i)^(provided.charCodeAt(i)||0);if(diff)throw Error('TRUSTED_READER_UNAUTHORIZED');return {secret:vars.PREMIUM_DATA_SYNC_KEY,nonce};
}
export async function signedFundamentals(value:any,reader:{secret:string;nonce:string}){const text=JSON.stringify({...value,sourceProjectId:DIAGNOSTICS.sourceId});return new Response(text,{headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Stock-Lens-Sync-Signature':await syncSignature(reader.secret,reader.nonce+':'+text)}});}
const cache=new Map<string,{at:number;value:any}>(),pending=new Map<string,Promise<any>>();
export async function readSourceIntraday(symbol:string){
 const vars=env as any;if(hosting.project_id!==LOCKED_V2_SITE_ID||vars.PREMIUM_DATA_UPSTREAM!==DIAGNOSTICS.sourceUrl||!vars.PREMIUM_DATA_DISPATCH_TOKEN)throw Error('TRUSTED_SOURCE_CONFIGURATION');
 const response=await fetch(DIAGNOSTICS.sourceUrl+'/api/intraday?id='+encodeURIComponent(symbol),{headers:{'X-Stock-Lens-Reader-Client':LOCKED_V2_SITE_ID,'OAI-Sites-Authorization':'Bearer '+vars.PREMIUM_DATA_DISPATCH_TOKEN},redirect:'manual',signal:AbortSignal.timeout(16000)});
 const value=JSON.parse(await boundedText(response,180_000));
 if(!response.ok)throw Object.assign(Error('TRUSTED_INTRADAY_SOURCE_UNAVAILABLE'),{retry:{status:value.sourceStatus||'source_unavailable',nextRetryAt:value.nextRetryAt||new Date(Date.now()+60_000).toISOString()}});
 if(value.symbol!==symbol)throw Error('TRUSTED_INTRADAY_SYMBOL_MISMATCH');return value;
}
/** Public-market facts only; credentials stay server-side. Call after the member guard. */
export async function readSourceFundamentals(symbol:string){
 const vars=env as any;if(hosting.project_id!==LOCKED_V2_SITE_ID||vars.PREMIUM_DATA_UPSTREAM!==DIAGNOSTICS.sourceUrl||!vars.PREMIUM_DATA_SYNC_KEY||!vars.PREMIUM_DATA_DISPATCH_TOKEN)throw Error('TRUSTED_SOURCE_CONFIGURATION');
 const hit=cache.get(symbol);if(hit&&Date.now()-hit.at<30_000)return hit.value;if(pending.has(symbol))return pending.get(symbol);
 const task=(async()=>{const stamp=String(Date.now()),nonce=crypto.randomUUID(),r=await fetch(DIAGNOSTICS.sourceUrl+path+'?symbol='+encodeURIComponent(symbol),{headers:{'X-Stock-Lens-Reader-Client':LOCKED_V2_SITE_ID,'OAI-Sites-Authorization':'Bearer '+vars.PREMIUM_DATA_DISPATCH_TOKEN,'X-Stock-Lens-Sync-Time':stamp,'X-Stock-Lens-Sync-Nonce':nonce,'X-Stock-Lens-Sync-Signature':await signature(vars.PREMIUM_DATA_SYNC_KEY,stamp,nonce,symbol,LOCKED_V2_SITE_ID)},redirect:'manual',signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('TRUSTED_SOURCE_HTTP_'+r.status);const text=await boundedText(r,180_000);await verifySyncBody(vars.PREMIUM_DATA_SYNC_KEY,nonce,text,r.headers.get('X-Stock-Lens-Sync-Signature')||'');const value=JSON.parse(text);if(value.sourceProjectId!==DIAGNOSTICS.sourceId||value.symbol!==symbol||value.version!=='fundamentals-v29')throw Error('TRUSTED_SOURCE_IDENTITY');if(cache.size>=30)cache.delete(cache.keys().next().value!);cache.set(symbol,{at:Date.now(),value});return value;})();pending.set(symbol,task);try{return await task;}finally{pending.delete(symbol);}
}
