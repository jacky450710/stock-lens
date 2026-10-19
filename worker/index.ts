import handler from 'vinext/server/app-router-entry';
import {probeApiDenied,probeBlockedPath,PROBE_CSP} from '../probe/server-boundary';
export default {
 async scheduled(){return;},
 async fetch(request:Request,environment:any,context:any):Promise<Response>{
  if(!['GET','HEAD'].includes(request.method)||probeBlockedPath(new URL(request.url).pathname))return probeApiDenied();
  const response=await handler.fetch(request,environment,context),headers=new Headers(response.headers);
  headers.set('Content-Security-Policy',PROBE_CSP);headers.set('Cache-Control','private, no-store');
  headers.set('Referrer-Policy','no-referrer');headers.set('X-Content-Type-Options','nosniff');
  headers.set('X-Stock-Lens-Test-Mode','synthetic-no-storage');
  return new Response(response.body,{status:response.status,headers});
 }
};
