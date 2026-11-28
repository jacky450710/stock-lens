/** Explicit UTF-8 for direct browser JSON views as well as fetch().json(). */
export function jsonUtf8(value:unknown,init:ResponseInit={}){
 const headers=new Headers(init.headers);
 headers.set('Content-Type','application/json; charset=utf-8');
 headers.set('X-Content-Type-Options','nosniff');
 return Response.json(value,{...init,headers});
}

export async function boundedText(response:Response,maxBytes:number){
 const length=Number(response.headers.get('content-length'));if(length>maxBytes){await response.body?.cancel().catch(()=>{});throw Error('SOURCE_BODY_TOO_LARGE');}
 const reader=response.body?.getReader();if(!reader)return '';const decoder=new TextDecoder();let size=0,text='';
 try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes){await reader.cancel();throw Error('SOURCE_BODY_TOO_LARGE');}text+=decoder.decode(value,{stream:true});}return text+decoder.decode();}finally{reader.releaseLock();}
}
