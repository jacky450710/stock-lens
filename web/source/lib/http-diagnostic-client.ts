/** Serialized into nonce-authorized HTML; no provider credentials or external dependencies. */
export function httpDiagnosticClient(path:string,bootstrap:boolean,pageRequestId:string){
 const protocol='source-http-diagnostics-v2',button=document.getElementById(bootstrap?'start':'run') as HTMLButtonElement,out=document.getElementById(bootstrap?'out':'result')!;
 out.textContent=JSON.stringify({stage:'PAGE_LOADED',requestId:pageRequestId});
 const display=(value:unknown)=>{out.textContent+='\n'+JSON.stringify(value,null,2);};
 async function read(response:Response){const contentType=response.headers.get('Content-Type')||'',base={httpStatus:response.status,contentType,requestId:pageRequestId};
  if(response.redirected||response.type==='opaqueredirect'||response.status>=300&&response.status<400)return {...base,errorCode:'HTTP_DIAGNOSTICS_UNEXPECTED_REDIRECT',valid:false,data:null};
  if(!/^application\/json(?:;|$)/i.test(contentType))return {...base,errorCode:'HTTP_DIAGNOSTICS_NON_JSON',valid:false,data:null};
  try{const data=await response.json();if(!data||data.protocol!==protocol||data.requestId!==pageRequestId)return {...base,errorCode:'HTTP_DIAGNOSTICS_RESPONSE_CONTRACT_INVALID',valid:false,data:null};return {...base,errorCode:data.errorCode||null,valid:true,data};}catch{return {...base,errorCode:'HTTP_DIAGNOSTICS_INVALID_JSON',valid:false,data:null};}
 }
 button.onclick=async()=>{button.disabled=true;const common={credentials:'same-origin' as const,redirect:'manual' as const,cache:'no-store' as const,headers:{'X-Stock-Lens-Diagnostic-Request-Id':pageRequestId}};
  try{let ready=false;for(let i=0;i<(bootstrap?60:1);i++){const r=await read(await fetch(path+'/readiness',common));display({...r,stage:r.valid&&r.data.ready===true?'READY':'READINESS_RESPONSE'});if(!r.valid)return;if(r.httpStatus===200&&r.data.ready===true&&r.data.enabled===true){ready=true;break;}if(r.errorCode!=='HTTP_DIAGNOSTICS_DISABLED')return;await new Promise(resolve=>setTimeout(resolve,5000));}if(!ready){display({errorCode:'HTTP_DIAGNOSTICS_ACTIVATION_PENDING',requestId:pageRequestId});return;}
   const targets=bootstrap?['twse-price','tpex-csv-11370','tpex-csv-11371','tpex-price']:[(document.getElementById('target') as HTMLSelectElement).value];
   for(const target of targets){display({stage:'POST_SENT',target,requestId:pageRequestId});const r=await read(await fetch(path,{...common,method:'POST',headers:{...common.headers,'Content-Type':'application/json','X-Stock-Lens-Diagnostic':'readonly-v1'},body:JSON.stringify({target})}));display({...r,target});if(!r.valid||r.httpStatus!==200)return;}
  }catch{display({errorCode:'HTTP_DIAGNOSTICS_BROWSER_NETWORK_ERROR',httpStatus:null,contentType:null,requestId:pageRequestId});}
 };
}
