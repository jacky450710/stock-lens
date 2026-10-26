'use client';
// Foreground checkpoint requests only. The server owns identity, CSRF, recovery
// evidence, scope and lease checks. No credential or update authority is in JS.
const PATH='/api/source-update';
export const NATIVE_PERSISTENCE_PROGRESS='stock-lens-native-persistence-progress';
export const PERSISTENCE_CLIENT_LIMITS={steps:400,wallMs:480000,requestMs:15000,minWaitMs:600,maxWaitMs:5000};
type DriverDeps={fetch:typeof fetch;now:()=>number;sleep:(ms:number,signal?:AbortSignal)=>Promise<void>};
export function createNativePersistenceDriver(deps:DriverDeps){
 let pending:Promise<any>|null=null;
 return function drive(force=false,signal?:AbortSignal,onProgress:(view:any)=>void=()=>{}){
  if(pending)return pending;
  pending=(async()=>{
   const start=deps.now();let sent=0,view:any;
   const failure=(errorCode:string)=>({status:'paused',errorCode,resumable:true,continuesAfterClose:false,requestsSent:sent});
   async function read(action?:string){
    if(signal?.aborted)throw Error('SOURCE_PERSISTENCE_CANCELLED');
    const remaining=PERSISTENCE_CLIENT_LIMITS.wallMs-(deps.now()-start);if(remaining<=0)throw Error('SOURCE_PERSISTENCE_WALL_LIMIT');
    const timeout=AbortSignal.timeout(Math.min(PERSISTENCE_CLIENT_LIMITS.requestMs,remaining));
    const r=await deps.fetch(PATH,{method:action?'POST':'GET',credentials:'same-origin',cache:'no-store',signal:signal?AbortSignal.any([signal,timeout]):timeout,...(action?{headers:{'Content-Type':'application/json','X-Stock-Lens-Update':'native-v1'},body:JSON.stringify({action})}:{})});
    const type=r.headers.get('Content-Type')||'';if(!/^application\/json(?:;|$)/i.test(type))throw Error('SOURCE_PERSISTENCE_NON_JSON');
    const body=await r.json();if(!r.ok){const code=typeof body?.errorCode==='string'&&/^SOURCE_UPDATER_[A-Z_]+$/.test(body.errorCode)?body.errorCode:'SOURCE_PERSISTENCE_REQUEST_FAILED';throw Error(code);}
    if(body?.protocol!=='source-native-update-v1'||body.continuesAfterClose!==false||body.continuation!=='awaited-http-checkpoint')throw Error('SOURCE_PERSISTENCE_PROTOCOL_INVALID');
    return body;
   }
   try{
    // This authenticated GET is required before any write request. Disabled or
    // non-owner callers never POST, and retries never mint service credentials.
    view=await read();onProgress(view);
    if(view.writerEnabled===false)return failure('SOURCE_UPDATER_DISABLED');
    if(view.recoveryStatus&&view.recoveryStatus!=='VALID')return failure('SOURCE_UPDATER_RECOVERY_REQUIRED');
    let action=force?'force':view.status==='running'?'continue':'check';
    while(sent<PERSISTENCE_CLIENT_LIMITS.steps){
     if(deps.now()-start>=PERSISTENCE_CLIENT_LIMITS.wallMs)return failure('SOURCE_PERSISTENCE_WALL_LIMIT');
     if(signal?.aborted)return failure('SOURCE_PERSISTENCE_CANCELLED');
     sent++;view=await read(action);onProgress(view);
     if(['current','partial','not-started','waiting','bounded'].includes(view.status))return {...view,requestsSent:sent};
     if(!['running','paced','already-running'].includes(view.status))return failure('SOURCE_PERSISTENCE_STATUS_INVALID');
     const wait=Number(view.nextStepAfterMs);await deps.sleep(Math.min(PERSISTENCE_CLIENT_LIMITS.maxWaitMs,Math.max(PERSISTENCE_CLIENT_LIMITS.minWaitMs,Number.isFinite(wait)?wait:600)),signal);
     action='continue';
    }
    return failure('SOURCE_PERSISTENCE_STEP_LIMIT');
   }catch(e){const message=e instanceof Error?e.message:'';return failure(signal?.aborted?'SOURCE_PERSISTENCE_CANCELLED':/^(SOURCE_PERSISTENCE|SOURCE_UPDATER)_[A-Z_]+$/.test(message)?message:'SOURCE_PERSISTENCE_CONNECTION_FAILED');}
  })().finally(()=>{pending=null;});
  return pending;
 };
}
const sleep=(ms:number,signal?:AbortSignal)=>new Promise<void>((resolve,reject)=>{if(signal?.aborted){reject(Error('SOURCE_PERSISTENCE_CANCELLED'));return;}const abort=()=>{clearTimeout(timer);reject(Error('SOURCE_PERSISTENCE_CANCELLED'));};const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);signal?.addEventListener('abort',abort,{once:true});});
const browserDriver=createNativePersistenceDriver({fetch:(...args)=>fetch(...args),now:()=>Date.now(),sleep});
let browserPending:Promise<any>|null=null;
export function requestOwnerPersistence(force=false){
 if(browserPending)return browserPending;
 const abort=new AbortController(),stop=()=>abort.abort();window.addEventListener('pagehide',stop,{once:true});
 browserPending=browserDriver(force,abort.signal,view=>window.dispatchEvent(new CustomEvent(NATIVE_PERSISTENCE_PROGRESS,{detail:view}))).finally(()=>{window.removeEventListener('pagehide',stop);browserPending=null;});
 return browserPending;
}
