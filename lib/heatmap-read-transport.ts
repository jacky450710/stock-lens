import {LOCKED_V2_SITE_ID} from './deployment-identity';
import hosting from '../.openai/hosting.json';
import {env} from 'cloudflare:workers';
import {syncSignature,verifySyncBody} from './trusted-market-snapshot';
import {boundedText} from './premium-batch-writer';
import {DIAGNOSTICS} from './writer-diagnostics-protocol';
const path='/api/market-heatmap?protocol=heatmap-v26';
export async function verifyHeatmapReader(req:Request){
 const secret=(env as any).PREMIUM_DATA_SYNC_KEY,stamp=req.headers.get('X-Stock-Lens-Sync-Time')||'',nonce=req.headers.get('X-Stock-Lens-Sync-Nonce')||'';
 if(hosting.project_id!==DIAGNOSTICS.sourceId||(env as any).PREMIUM_DATA_UPSTREAM||new URL(req.url).search!=='?protocol=heatmap-v26'||!secret||!/^\d{13}$/.test(stamp)||Math.abs(Date.now()-Number(stamp))>60000||!/^[-a-zA-Z0-9]{16,80}$/.test(nonce))throw Error('HEATMAP_READER_UNAUTHORIZED');
 const expected=await syncSignature(secret,'heatmap-v26:'+stamp+':'+nonce+':'+path),signature=req.headers.get('X-Stock-Lens-Sync-Signature')||'';
 let diff=expected.length^signature.length;for(let i=0;i<expected.length;i++)diff|=expected.charCodeAt(i)^(signature.charCodeAt(i)||0);if(diff)throw Error('HEATMAP_READER_UNAUTHORIZED');return {secret,nonce};
}
export async function signedHeatmap(data:any,reader:{secret:string;nonce:string}){const text=JSON.stringify({...data,sourceProjectId:DIAGNOSTICS.sourceId});return new Response(text,{headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Stock-Lens-Sync-Signature':await syncSignature(reader.secret,reader.nonce+':'+text)}});}
let latest:{at:number;value:any}|null=null,inFlight:Promise<any>|null=null;
export async function readSourceHeatmap(){
 const vars=env as any;if(hosting.project_id!==LOCKED_V2_SITE_ID||vars.PREMIUM_DATA_UPSTREAM!==DIAGNOSTICS.sourceUrl||!vars.PREMIUM_DATA_SYNC_KEY||!vars.PREMIUM_DATA_DISPATCH_TOKEN)throw Error('HEATMAP_UPSTREAM_UNAVAILABLE');
 if(latest&&Date.now()-latest.at<10000)return latest.value;if(inFlight)return inFlight;
 inFlight=(async()=>{const stamp=String(Date.now()),nonce=crypto.randomUUID();const response=await fetch(DIAGNOSTICS.sourceUrl+path,{method:'GET',headers:{'X-Stock-Lens-Reader-Client':LOCKED_V2_SITE_ID,'OAI-Sites-Authorization':'Bearer '+vars.PREMIUM_DATA_DISPATCH_TOKEN,'X-Stock-Lens-Sync-Time':stamp,'X-Stock-Lens-Sync-Nonce':nonce,'X-Stock-Lens-Sync-Signature':await syncSignature(vars.PREMIUM_DATA_SYNC_KEY,'heatmap-v26:'+LOCKED_V2_SITE_ID+':'+stamp+':'+nonce+':'+path)},redirect:'manual',signal:AbortSignal.timeout(5000)});if(!response.ok)throw Error('HEATMAP_UPSTREAM_UNAVAILABLE');const text=await boundedText(response,6_000_000);await verifySyncBody(vars.PREMIUM_DATA_SYNC_KEY,nonce,text,response.headers.get('X-Stock-Lens-Sync-Signature')||'');const value=JSON.parse(text);if(value.sourceProjectId!==DIAGNOSTICS.sourceId||value.universeVersion!=='premium-heatmap-v26'||!Array.isArray(value.stocks))throw Error('HEATMAP_UPSTREAM_INVALID');latest={at:Date.now(),value};return value;})();try{return await inFlight;}finally{inFlight=null;}
}
