'use client';
import {screenDisk} from './nas-analytics-disk';
import type {FinancialMarket, FinancialScreenMetric} from './financial-report';
import {readApiJson} from './client-api-error';

export type FinancialScreenSnapshot={records:FinancialScreenMetric[];readAt:number};
const retained=new Map<FinancialMarket,FinancialScreenSnapshot>();
const pending=new Map<FinancialMarket,Promise<FinancialScreenSnapshot>>();
const ttl=15*60_000;
function isFinancialRecord(row:unknown,market:FinancialMarket):row is FinancialScreenMetric{
 if(!row||typeof row!=='object')return false;
 const value=row as Partial<FinancialScreenMetric>;
 return value.market===market&&typeof value.symbol==='string'&&/^[1-9]\d{3}$/.test(value.symbol)&&Number.isInteger(value.period);
}
export const currentFinancialScreen=(market:FinancialMarket)=>retained.get(market);
export async function cachedFinancialScreen(market:FinancialMarket){
 if(retained.has(market))return retained.get(market);
 const stored=await screenDisk<FinancialScreenSnapshot>(undefined,`financials-${market}`);
 if(stored&&Array.isArray(stored.records)&&Date.now()-stored.readAt<7*86400000&&!retained.has(market)){
  const records=stored.records.filter(row=>isFinancialRecord(row,market));
  if(records.length)retained.set(market,{...stored,records});
 }
 return retained.get(market);
}
export function requestFinancialScreen(market:FinancialMarket,refresh=false){
 const active=pending.get(market);
 if(active)return active;
 const task=(async()=>{
  const old=await cachedFinancialScreen(market);
  if(old&&!refresh&&Date.now()-old.readAt<ttl)return old;
  const query=new URLSearchParams({screen:'financials',financialMarket:market});
  const data=await fetch('/api/today-dashboard?'+query,{cache:'no-store',signal:AbortSignal.timeout(16500)}).then(readApiJson);
  if(data.market!==market||!Array.isArray(data.records)||!data.records.length)throw Error('FINANCIAL_SCREEN_EMPTY');
  const records=new Map<string,FinancialScreenMetric>(old?.records.map(row=>[row.symbol,row]));
  for(const row of data.records){
   if(!isFinancialRecord(row,market))continue;
   const previous=records.get(row.symbol);
   if(!previous||row.period>=previous.period)records.set(row.symbol,row);
  }
  const saved={records:[...records.values()],readAt:Date.now()};
  retained.set(market,saved);
  void screenDisk(saved,`financials-${market}`);
  return saved;
 })().finally(()=>pending.delete(market));
 pending.set(market,task);
 return task;
}
