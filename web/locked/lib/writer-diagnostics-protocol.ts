import {env} from 'cloudflare:workers';
import {syncSignature,verifySyncBody} from './trusted-market-snapshot';
import {boundedText,resourceExceeded} from './premium-batch-writer';

export const DIAGNOSTICS={version:'premium-diagnostics-v25c-1',sourceId:'appgprj_6ac7d3e5dd448191a733e606cae4b7b2',lockedId:'appgprj_6ac832f53dc48191aba115ae4ad6a064',sourceUrl:'https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site',path:'/internal/writer-diagnostics',batchSize:5} as const;
export const validOperationId=(id:unknown):id is string=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
export function diagnosticError(error:unknown){const message=error instanceof Error?error.message:String(error);if(resourceExceeded(message))return 'RESOURCE_EXCEEDED';if(/timeout|abort/i.test(message))return 'SOURCE_TIMEOUT';return /^[A-Z][A-Z0-9_]{2,90}$/.test(message)?message:'DIAGNOSTIC_OPERATION_FAILED';}
export async function diagnosticSignature(secret:string,stamp:string,nonce:string,method:string,body:string){return syncSignature(secret,['writer-diagnostics-v25c',DIAGNOSTICS.lockedId,stamp,nonce,method,DIAGNOSTICS.path,body].join('\n'));}
export async function diagnosticResponse(body:unknown,secret:string,nonce:string,status=200){const text=JSON.stringify(body);return new Response(text,{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Stock-Lens-Sync-Signature':await syncSignature(secret,nonce+':'+text)}});}
export async function requestSourceDiagnostics(body?:unknown){
 const vars=env as any;if(vars.PREMIUM_DATA_UPSTREAM!==DIAGNOSTICS.sourceUrl||!vars.PREMIUM_DATA_SYNC_KEY||!vars.PREMIUM_DATA_DISPATCH_TOKEN)throw Error('DIAGNOSTIC_SOURCE_CONFIGURATION_MISSING');
 const stamp=String(Date.now()),nonce=crypto.randomUUID(),method=body?'POST':'GET',text=body?JSON.stringify(body):'';
 const response=await fetch(DIAGNOSTICS.sourceUrl+DIAGNOSTICS.path,{method,body:body?text:undefined,headers:{'Content-Type':'application/json','OAI-Sites-Authorization':'Bearer '+vars.PREMIUM_DATA_DISPATCH_TOKEN,'X-Stock-Lens-Sync-Time':stamp,'X-Stock-Lens-Sync-Nonce':nonce,'X-Stock-Lens-Sync-Signature':await diagnosticSignature(vars.PREMIUM_DATA_SYNC_KEY,stamp,nonce,method,text)},redirect:'manual',signal:AbortSignal.timeout(25000)});
 const result=await boundedText(response,96000);if(!response.ok&&resourceExceeded(result))throw Error('RESOURCE_EXCEEDED');
 await verifySyncBody(vars.PREMIUM_DATA_SYNC_KEY,nonce,result,response.headers.get('X-Stock-Lens-Sync-Signature')||'');
 const data=JSON.parse(result);if(!response.ok)throw Error(diagnosticError(data.error));
 if(data.source?.siteId!==DIAGNOSTICS.sourceId||data.protocol!==DIAGNOSTICS.version)throw Error('DIAGNOSTIC_SOURCE_IDENTITY_MISMATCH');return data;
}
