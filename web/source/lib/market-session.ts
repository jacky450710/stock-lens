'use client';
import {useEffect,useRef,useState} from 'react';
import {smartConditions} from './smart-stock-screen';
// Only discrete controls may survive a reload. Queries, parsed messages,
// result sets and navigation pools stay in this tab's in-memory map.
const tabs=['dashboard','today','waterfall','ranking','watch'];
const choices=new Map<string,readonly unknown[]>([
 ['active-tab',tabs],['ranking-view',['institution','quiet','contrarian','anomaly','cross']],
 ['ranking-scope',['foreign','trust','together','streak']],['ranking-side',['buy','sell']],
 ['ranking-period',[1,5,10]],['ranking-unit',['amount','lots']],['ranking-cross',['same','opposite']],
 ['ranking-streakInstitution',['foreign','trust']],['ranking-kind',['institutional','trust']],
 ['ranking-market',['all','TWSE','TPEx']],['strategy-market',['all','TWSE','TPEx']],
 ['strategy-sort',['default','high','low']],['strategy-minute-frame',[0,5,15,60]],
]);
const multiple=new Map<string,readonly unknown[]>([
 ['smart-conditions',smartConditions.map(([key])=>key)],
 ['strategy-filters',['short','long','burger','threeRatesUp','relativeStrength','cashFountain']],
 ['strategy-score-bands',['90+','80–89','70–79','<70']],
 ['strategy-minute-periods',[5,10,20]],['strategy-overlays',['foreignBuy','trustBuy','together','dailyMA']],
]);
const flags=['ranking-strategies','ranking-etfOpen','smart-open'];
const limits=['ranking-limit','smart-limit'];
function preference(key:string,value:unknown){
 if(choices.has(key))return choices.get(key)!.includes(value);
 const options=multiple.get(key);
 if(options)return Array.isArray(value)&&value.length<=options.length&&value.every(v=>options.includes(v));
 if(limits.includes(key))return typeof value==='number'&&Number.isSafeInteger(value)&&value>0;
 if(flags.includes(key))return typeof value==='boolean';
 if(key==='detail-origin'&&value&&typeof value==='object'){
  const origin=value as {tab:string;scrollY:number};
  return Object.keys(origin).length===2&&tabs.includes(origin.tab)&&Number.isFinite(origin.scrollY);
 }
 return false;
}
const memory=new Map<string,unknown>();
function matchesSessionShape(value:unknown,fallback:unknown){
 if(fallback===null)return true;
 if(value===null||typeof value!==typeof fallback||Array.isArray(value)!==Array.isArray(fallback))return false;
 return typeof fallback!=='number'||Number.isFinite(value);
}
export function readMarketSession<T>(key:string,fallback:T):T{
 if(typeof window==='undefined')return fallback;
 const known=memory.get(key);
 if(known!==undefined&&matchesSessionShape(known,fallback))return known as T;
 try{
  if(!choices.has(key)&&!multiple.has(key)&&!flags.includes(key)&&!limits.includes(key)&&key!=='detail-origin')return fallback;
  const raw=window.sessionStorage.getItem('stock-lens:view:'+key);
  if(raw){const value:unknown=JSON.parse(raw);if(preference(key,value)&&matchesSessionShape(value,fallback))return value as T;}
 }catch{}
 return fallback;
}
export function writeMarketSession<T>(key:string,value:T){
 memory.set(key,value);
 try{
  if(preference(key,value))window.sessionStorage.setItem('stock-lens:view:'+key,JSON.stringify(value));
 }catch{}
}
export function useMarketSession<T>(key:string,fallback:T){const [value,setValue]=useState<T>(fallback),[ready,setReady]=useState(false);const initial=useRef(fallback);useEffect(()=>{setValue(readMarketSession(key,initial.current));setReady(true);},[key]);useEffect(()=>{if(ready)writeMarketSession(key,value);},[key,value,ready]);return [value,setValue,ready] as const;}
export function selectStockPool(symbols:string[],source:string){writeMarketSession('stock-pool',{symbols:[...new Set(symbols)],source});window.dispatchEvent(new Event('stock-lens-stock-pool'));}
