export function isRequestAbort(error:unknown){
 return (error as {name?:string}|null)?.name==='AbortError';
}

/** Keep caller cancellation and a read deadline on browsers without AbortSignal.any/timeout. */
export async function withRequestTimeout<T>(ms:number,read:(signal:AbortSignal)=>Promise<T>,parent?:AbortSignal){
 const controller=new AbortController();
 const abort=()=>controller.abort();
 if(parent?.aborted)abort();
 else parent?.addEventListener('abort',abort,{once:true});
 let timedOut=false;
 const timer=setTimeout(()=>{timedOut=true;abort();},ms);
 try{return await read(controller.signal);}
 catch(error){if(timedOut&&!parent?.aborted)throw new DOMException('Request timed out','TimeoutError');throw error;}
 finally{clearTimeout(timer);parent?.removeEventListener('abort',abort);}
}
