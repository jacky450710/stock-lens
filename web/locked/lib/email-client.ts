'use client';
import {readApiJson} from './client-api-error';

export async function memberAPI(action:string,body:Record<string,unknown>={}){
 const response=await fetch('/api/member',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...body})});
 const result=await readApiJson(response);
 if(action==='login'||action==='signup'){
  const current=await profile();
  if(!current?.id||current.id!==result.member?.id)throw Error('會員登入狀態尚未同步，請重新登入');
  result.member=current;
 }
 window.dispatchEvent(new Event('stock-lens-auth'));
 return result;
}

export async function profile(){
 const response=await fetch('/api/member',{credentials:'same-origin',cache:'no-store'});
 if(response.status===401)return null;
 return (await readApiJson(response)).member;
}
