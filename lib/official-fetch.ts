/** One same-origin official redirect only; never forward credentials or follow arbitrary hosts. */
export async function fetchOfficialJson(url:string,options:RequestInit={}){
 const target=new URL(url);if(target.protocol!=='https:'||!['www.tpex.org.tw','www.twse.com.tw'].includes(target.hostname))throw Error('OFFICIAL_HOST_REJECTED');
 const init={...options,redirect:'manual' as RequestRedirect};let response=await fetch(target,init),calls=1;
 // The original Sites updater uses this adapter too. One fixed same-official-host
 // alternative recovers MI_INDEX 5xx without new Cloudflare credentials.
 if(target.hostname==='www.twse.com.tw'&&target.pathname==='/rwd/zh/afterTrading/MI_INDEX'&&response.status>=500&&response.status<=599){
  await response.body?.cancel();const alternate=new URL(target);alternate.pathname='/exchangeReport/MI_INDEX';calls++;
  response=await fetch(alternate,init);
 }

 if([301,302,303,307,308].includes(response.status)){
  if(calls>=2){await response.body?.cancel();throw Error('OFFICIAL_REDIRECT_LIMIT');}
  const location=response.headers.get('location');if(!location)throw Error('OFFICIAL_REDIRECT_MISSING');
  const next=new URL(location,target);
  let pathname:string;try{pathname=decodeURIComponent(next.pathname);}catch{throw Error('OFFICIAL_REDIRECT_REJECTED');}
  if(next.origin!==target.origin||/login|captcha|challenge/i.test(pathname))throw Error('OFFICIAL_REDIRECT_REJECTED');
  if(/(?:^|\/)errors?(?:\/|$|\.)/i.test(pathname))throw Error('OFFICIAL_REDIRECT_ERROR_PAGE');
  for(const [key,value]of target.searchParams)if(!next.searchParams.has(key))next.searchParams.set(key,value);
  response=await fetch(next,init);
 }
 if(response.ok&&/text\/html|application\/xhtml/i.test(response.headers.get('content-type')||''))throw Error('OFFICIAL_RESPONSE_HTML');
 return response;
}
