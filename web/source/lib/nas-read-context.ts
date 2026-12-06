import {AsyncLocalStorage} from 'node:async_hooks';
export type NasReadAttempt={path:string;errorCode:string|null;httpStatus:number|null};
export type NasReadDiagnostic={symbol:string;market:string;path:string;errorCode:string|null;httpStatus:number|null;attempts:NasReadAttempt[];generationId?:string};
const storage=new AsyncLocalStorage<Map<string,NasReadDiagnostic>>();
export function recordNasRead(diagnostic:NasReadDiagnostic){storage.getStore()?.set(diagnostic.symbol,diagnostic);}
export const nasReadDiagnostic=(symbol:string)=>storage.getStore()?.get(symbol);
/** Request diagnostics only. Credentials are always Sites server secrets. */
export async function withNasReadContext<T>(request:Request,fn:()=>Promise<T>){return storage.run(new Map(),async()=>{const result=await fn();
 // Retire the former credential cookie without reading/decrypting its payload.
 if(result instanceof Response&&/(?:^|;\s*)__Host-stock-lens-data=/.test(request.headers.get('cookie')||'')){const headers=new Headers(result.headers);headers.append('Set-Cookie','__Host-stock-lens-data=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0');return new Response(result.body,{status:result.status,statusText:result.statusText,headers}) as T;}
 return result;
});}
