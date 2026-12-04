/** Keep caller cancellation and a read deadline on browsers without AbortSignal.any/timeout. */
export async function withRequestTimeout<T>(ms:number,read:(signal:AbortSignal)=>Promise<T>,parent?:AbortSignal){
 const controller=new AbortController();
 const abort=()=>controller.abort();
 if(parent?.aborted)abort();
 else parent?.addEventListener('abort',abort,{once:true});
 const timer=setTimeout(abort,ms);
 try{return await read(controller.signal);}
 finally{clearTimeout(timer);parent?.removeEventListener('abort',abort);}
}
