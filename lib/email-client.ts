'use client';
import {apiErrorMessage} from './client-api-error';
export async function memberAPI(action:string,body:Record<string,unknown>={}){const r=await fetch('/api/member',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...body})}),j=await r.json();if(!r.ok)throw Error(apiErrorMessage(j,'會員操作失敗'));window.dispatchEvent(new Event('stock-lens-auth'));return j}
export async function profile(){const r=await fetch('/api/member',{cache:'no-store'});if(r.status===401)return null;const j=await r.json();if(!r.ok)throw Error(apiErrorMessage(j,'會員資料載入失敗'));return j.member}
