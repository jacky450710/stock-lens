/** Public official HTTP metadata only; never headers, credentials, body or member identity. */
export function tpexEvidenceUrl(value:string){
 try{const u=new URL(value);if(u.username||u.password)return null;
  const safe=new URL(u.origin+u.pathname);
  if(u.origin==='https://www.tpex.org.tw')for(const [key,value] of u.searchParams){
   if(['date','code','id','type','sect','response'].includes(key)&&/^[A-Za-z0-9/_.-]{0,32}$/.test(value))safe.searchParams.append(key,value);
  }
  return safe.toString();
 }catch{return null;}
}
export function recordTpexHttp(request:URL,response:Response){
 if(request.origin!=='https://www.tpex.org.tw')return;
 const location=response.headers.get('location');let redirect:string|null=null;try{if(location)redirect=tpexEvidenceUrl(new URL(location,request).toString());}catch{/* Metadata cannot turn a malformed Location into a second network request. */}
 const contentType=response.headers.get('content-type'),errorCode=redirect&&/\/errors?(?:[/?#]|$)/i.test(redirect)?'OFFICIAL_REDIRECT_ERROR_PAGE':!response.ok?'OFFICIAL_HTTP_'+response.status:contentType&&/text\/html|application\/xhtml/i.test(contentType)?'OFFICIAL_RESPONSE_HTML':null;
 console.info(JSON.stringify({event:'official_tpex_http',requestUrl:tpexEvidenceUrl(request.toString()),responseUrl:response.url?tpexEvidenceUrl(response.url):null,httpStatus:response.status,contentType:contentType||'NOT_PROVIDED',responseUrlAvailable:!!response.url,redirect,errorCode,validation:'HTTP_ONLY_NOT_DATA_VERIFIED',redirectMode:'manual',persisted:false}));
}
/** Fixed alternatives only. Auth, throttling, timeouts, valid JSON with bad data are not retry signals. */
export function tpexFormatFailure(error:unknown){
 return error instanceof Error&&['OFFICIAL_REDIRECT_ERROR_PAGE','OFFICIAL_RESPONSE_HTML','OFFICIAL_ONLINE_CONTENT_TYPE_INVALID','OFFICIAL_PUBLIC_CONTENT_TYPE_INVALID','OFFICIAL_PUBLIC_HTTP_302'].includes(error.message);
}
