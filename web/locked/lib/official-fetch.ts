/** One same-origin official redirect only; never forward credentials or follow arbitrary hosts. */
export async function fetchOfficialJson(url:string,options:RequestInit={}){
 const target=new URL(url);if(target.protocol!=='https:'||!['www.tpex.org.tw','www.twse.com.tw'].includes(target.hostname))throw Error('OFFICIAL_HOST_REJECTED');
 const init={...options,redirect:'manual' as RequestRedirect};let response=await fetch(target,init);
 if([301,302,303,307,308].includes(response.status)){
  const location=response.headers.get('location');if(!location)throw Error('OFFICIAL_REDIRECT_MISSING');
  const next=new URL(location,target);
  if(next.origin!==target.origin||/login|captcha|challenge/i.test(next.pathname))throw Error('OFFICIAL_REDIRECT_REJECTED');
  for(const [key,value]of target.searchParams)if(!next.searchParams.has(key))next.searchParams.set(key,value);
  response=await fetch(next,init);
 }
 return response;
}
