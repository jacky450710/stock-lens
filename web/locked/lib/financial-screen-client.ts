'use client';
import {screenDisk} from './nas-analytics-disk';
import type {FinancialMarket, FinancialScreenMetric} from './financial-report';
import {readApiJson} from './client-api-error';

export type FinancialScreenSnapshot={records:FinancialScreenMetric[];readAt:number};
const retained=new Map<FinancialMarket,FinancialScreenSnapshot>();
const pending=new Map<FinancialMarket,Promise<FinancialScreenSnapshot>>();
const ttl=15*60_000;
export const currentFinancialScreen=(market:FinancialMarket)=>retained.get(market);
export async function cachedFinancialScreen(market:FinancialMarket){
 if(retained.has(market))return retained.get(market);
 const stored=await screenDisk<FinancialScreenSnapshot>(undefined,`financials-${market}`);
 if(stored&&Array.isArray(stored.records)&&stored.records.length&&Date.now()-stored.readAt<7*86400000&&!retained.has(market))retained.set(market,stored);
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
  const key=(r:FinancialScreenMetric)=>r.symbol;
  const records=new Map<string,FinancialScreenMetric>();
  for(const row of [...old?.records||[],...data.records] as FinancialScreenMetric[]){
   const previous=records.get(key(row));
   if(row.market!==market||!/^[1-9]\d{3}$/.test(row.symbol)||!Number.isInteger(row.period))continue;
   if(!previous||row.period>previous.period||row.period===previous.period)records.set(key(row),row);
  }
  const saved={records:[...records.values()],readAt:Date.now()};
  retained.set(market,saved);
  void screenDisk(saved,`financials-${market}`);
  return saved;
 })().finally(()=>pending.delete(market));
 pending.set(market,task);
 return task;
}
