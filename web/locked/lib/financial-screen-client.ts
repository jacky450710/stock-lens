'use client';
import {mergePresent} from './smart-stock-screen';
import {financialScreenDisk,screenDisk} from './nas-analytics-disk';
import type {FinancialMarket} from './financial-report';
import type {PublishedFinancialMetric} from './nas-financial-reports';
import {readApiJson} from './client-api-error';
import {withRequestTimeout} from './request-timeout';

export type FinancialScreenSnapshot={records:PublishedFinancialMetric[];readAt:number;generationId:string|null;revenueSummary?:boolean};
const retained=new Map<FinancialMarket,FinancialScreenSnapshot>();
const pending=new Map<FinancialMarket,Promise<FinancialScreenSnapshot>>();
const ttl=15*60_000;
function isFinancialRecord(row:unknown,market:FinancialMarket):row is PublishedFinancialMetric{
 if(!row||typeof row!=='object')return false;
 const value=row as Partial<PublishedFinancialMetric>;
 return value.market===market&&typeof value.symbol==='string'&&/^[1-9]\d{3}$/.test(value.symbol)&&(Number.isInteger(value.period)||!!value.revenueMonth||Array.isArray(value.cashFlow?.history)&&value.cashFlow.history.length>0);
}
export const currentFinancialScreen=(market:FinancialMarket)=>retained.get(market);
export async function cachedFinancialScreen(market:FinancialMarket){
 if(retained.has(market))return retained.get(market);
 const stored=await financialScreenDisk<FinancialScreenSnapshot>(market)??await screenDisk<FinancialScreenSnapshot>(undefined,`financials-${market}`);
 if(stored&&Array.isArray(stored.records)&&Date.now()-stored.readAt<7*86400000&&!retained.has(market)){
  const records=stored.records.filter(row=>isFinancialRecord(row,market));
  if(records.length)retained.set(market,{...stored,generationId:stored.generationId??null,records});
 }
 return retained.get(market);
}
export function mergeFinancialRows(previous:PublishedFinancialMetric|undefined,row:PublishedFinancialMetric){
 if(!previous)return row;
 const latest=(row.period??0)>=(previous.period??0)?row:previous;
 const other=latest===row?previous:row;
 const merged=mergePresent(other,latest);
 if(other.period!==latest.period||other.comparison&&latest.comparison&&other.comparison!==latest.comparison){
  for(const key of ['comparison','changes','threeRatesUp','rates','quarterEps','cumulativeEps'] as const)
   Object.assign(merged,{[key]:latest[key]});
 }else{
  if(latest.changes)merged.changes=mergePresent(other.changes??undefined,latest.changes);
  if(latest.rates)merged.rates=mergePresent(other.rates,latest.rates);
 }
 if(previous.revenueMonth!==row.revenueMonth){
  const newer=(row.revenueMonth??'')>(previous.revenueMonth??'')?row:previous;
  for(const key of ['revenueMonth','revenue','yoy','mom','revenueGrowthMonths','revenueGrowing','revenueHigh12'] as const)
   Object.assign(merged,{[key]:newer[key]});
 }
 return merged;
}

export function requestFinancialScreen(market:FinancialMarket,refresh=false){
 const active=pending.get(market);
 if(active)return active;
 const task=(async()=>{
  const old=await cachedFinancialScreen(market);
  if(old&&!refresh&&Date.now()-old.readAt<ttl)return old;
  const query=new URLSearchParams({screen:'financials',financialMarket:market,...(refresh?{refresh:'1'}:{})});
  const data=await withRequestTimeout(16500,signal=>fetch('/api/today-dashboard?'+query,{cache:'no-store',signal}).then(readApiJson));
  if(data?.market!==market||!Array.isArray(data.records)||!data.records.length)throw Error('FINANCIAL_SCREEN_EMPTY');
  const generationId=typeof data.generationId==='string'?data.generationId:null;

  const records=new Map<string,PublishedFinancialMetric>(old?.records.map(r=>[r.symbol,r]));
  for(const row of data.records){
   if(!isFinancialRecord(row,market))continue;
   const previous=records.get(row.symbol);
   records.set(row.symbol,mergeFinancialRows(previous,row));
  }
  const saved={records:[...records.values()],readAt:Date.now(),generationId,revenueSummary:data.revenueSummary===true};
  retained.set(market,saved);
  void financialScreenDisk(market,saved);
  return saved;
 })().finally(()=>pending.delete(market));
 pending.set(market,task);
 return task;
}
