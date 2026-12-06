'use client';

const url=process.env.NEXT_PUBLIC_SUPABASE_URL||'https://bgbafoduqrbraehzzixf.supabase.co';
const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||'sb_publishable_JJL3Vr0Hj9KAj-ePRvT1PQ_gOr4p3Pb';
const storageKey='stock-lens-supabase-session';

export type Session={access_token:string;refresh_token:string;expires_at?:number;user:{id:string;email?:string}};
export function session():Session|null{if(typeof window==='undefined')return null;try{return JSON.parse(localStorage.getItem(storageKey)||'null')}catch{return null}}
function save(v:Session|null){if(typeof window==='undefined')return;v?localStorage.setItem(storageKey,JSON.stringify(v)):localStorage.removeItem(storageKey);window.dispatchEvent(new Event('supabase-auth'))}
async function auth(path:string,body:unknown){const r=await fetch(`${url}/auth/v1/${path}`,{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify(body)}),j=await r.json();if(!r.ok)throw Error(j.msg||j.error_description||j.message||'登入服務暫時無法完成操作');return j}
export async function signUp(email:string,password:string){const j=await auth('signup',{email,password});if(j.access_token)save(j);return j}
export async function signIn(email:string,password:string){const j=await auth('token?grant_type=password',{email,password});save(j);return j}
export async function signOut(){const s=session();if(s)await fetch(`${url}/auth/v1/logout`,{method:'POST',headers:{apikey:key,Authorization:`Bearer ${s.access_token}`}}).catch(()=>{});save(null)}
export async function accessToken(){return 'unlocked'}
export async function api(path:string,init:RequestInit={}){const token=await accessToken();if(!token)throw Error('請先登入會員。');const headers=new Headers(init.headers);headers.set('apikey',key);headers.set('Authorization',`Bearer ${token}`);if(init.body)headers.set('Content-Type','application/json');const r=await fetch(`${url}/rest/v1/${path}`,{...init,headers});const text=await r.text();const j=text?JSON.parse(text):null;if(!r.ok)throw Error(j?.message||j?.hint||'會員資料服務暫時無法完成操作');return j}
export async function profile(){const s=session();if(!s)return null;const rows=await api(`profiles?id=eq.${encodeURIComponent(s.user.id)}&select=*`),usage=await api(`analysis_usage?member_id=eq.${encodeURIComponent(s.user.id)}&charged=eq.true&select=member_id`);return rows?.[0]?{...rows[0],used:usage?.length||0,remaining:Math.max(0,Number(rows[0].credits)-(usage?.length||0))}:null}
export function onAuthChange(fn:()=>void){window.addEventListener('supabase-auth',fn);return()=>window.removeEventListener('supabase-auth',fn)}
