'use client';
import {useEffect,useRef,useState} from 'react';
const memory=new Map<string,unknown>();
function matchesSessionShape(value:unknown,fallback:unknown){
 if(fallback===null)return true;
 if(value===null||typeof value!==typeof fallback||Array.isArray(value)!==Array.isArray(fallback))return false;
 return typeof fallback!=='number'||Number.isFinite(value);
}
export function readMarketSession<T>(key:string,fallback:T):T{
 if(typeof window==='undefined')return fallback;
 try{
  const raw=sessionStorage.getItem('stock-lens:view:'+key);
  if(raw){const value:unknown=JSON.parse(raw);if(matchesSessionShape(value,fallback))return value as T;}
 }catch{}
 const known=memory.get(key);
 return known!==undefined&&matchesSessionShape(known,fallback)?known as T:fallback;
}
export function writeMarketSession<T>(key:string,value:T){memory.set(key,value);try{sessionStorage.setItem('stock-lens:view:'+key,JSON.stringify(value));}catch{}}
export function useMarketSession<T>(key:string,fallback:T){const [value,setValue]=useState<T>(fallback),[ready,setReady]=useState(false);const initial=useRef(fallback);useEffect(()=>{setValue(readMarketSession(key,initial.current));setReady(true);},[key]);useEffect(()=>{if(ready)writeMarketSession(key,value);},[key,value,ready]);return [value,setValue,ready] as const;}
export function selectStockPool(symbols:string[],source:string){writeMarketSession('stock-pool',{symbols:[...new Set(symbols)],source});window.dispatchEvent(new Event('stock-lens-stock-pool'));}
