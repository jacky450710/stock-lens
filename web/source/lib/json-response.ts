/** Explicit UTF-8 for direct browser JSON views as well as fetch().json(). */
export function jsonUtf8(value:unknown,init:ResponseInit={}){
 const headers=new Headers(init.headers);
 headers.set('Content-Type','application/json; charset=utf-8');
 headers.set('X-Content-Type-Options','nosniff');
 return Response.json(value,{...init,headers});
}
