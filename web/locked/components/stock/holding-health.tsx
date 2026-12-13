'use client';
import {useEffect,useMemo,useState} from 'react';
import {stockHealth} from '@/lib/focus-health';
import type {AnalyticsState} from '@/lib/nas-analytics-client';
import {currentFinancialScreen,requestFinancialScreen,type FinancialScreenSnapshot} from '@/lib/financial-screen-client';
import {normalizeDailyScreenRecords,type ScreenMetric} from '@/lib/smart-stock-screen';
import {withRequestTimeout} from '@/lib/request-timeout';
import {readApiJson} from '@/lib/client-api-error';
import './holding-health.css';

// One market snapshot per generation, shared across the watch list and all details.
type Daily={generation:string;records:Record<string,ScreenMetric>};
let cached:Daily|undefined;
export function rememberHealthDaily(generation:string,records:Daily['records']){
 if(generation&&Object.keys(records).length)cached={generation,records};
}
export function useHoldingHealth(data:AnalyticsState,active:boolean){
 const {snapshot,stocks}=data;
 const generation=snapshot?.generationId;
 const [daily,setDaily]=useState(cached);
 const [reports,setReports]=useState<Partial<Record<'TWSE'|'TPEx',FinancialScreenSnapshot>>>({});
 useEffect(()=>{
  if(!active||!generation)return;
  const controller=new AbortController();
  if(cached?.generation===generation)setDaily(cached);
  else void withRequestTimeout(8000,signal=>fetch('/api/today-dashboard?screen=daily&refresh=1',{signal,cache:'no-store'}).then(readApiJson),controller.signal)
   .then(value=>{
    if(controller.signal.aborted||value?.generationId!==generation)return;
    rememberHealthDaily(generation,normalizeDailyScreenRecords(value.records));
    setDaily(cached);
   }).catch(()=>{ /* Keep unknown indicators neutral on missing publications. */ });
  for(const market of ['TWSE','TPEx'] as const){
   const apply=(report?:FinancialScreenSnapshot)=>{
    if(report&&!controller.signal.aborted)setReports(old=>({...old,[market]:report}));
   };
   apply(currentFinancialScreen(market));
   void requestFinancialScreen(market).then(apply).catch(()=>apply(currentFinancialScreen(market)));
  }
  return ()=>controller.abort();
 },[active,generation]);
 return useMemo(()=>{
  if(!active)return undefined;
  const quotes=new Map(snapshot?.quotes.map(q=>[q.symbol,q]));
  const flows=new Map(stocks.map(s=>[s.symbol,s]));
  const revenues=new Map<string,Pick<ScreenMetric,'revenueMonth'|'yoy'>>();
  for(const report of Object.values(reports))for(const row of report.records)revenues.set(row.market+':'+row.symbol,row);
  return (id:string)=>{
   const quote=quotes.get(id),stock=flows.get(id),market=quote?.market??stock?.market;
   const key=market+':'+id;
   return stockHealth(quote,stock?.market===market?stock:undefined,market?snapshot?.calendarByMarket?.[market]??snapshot?.calendar:[],
    daily?.generation===generation?daily?.records[key]:undefined,revenues.get(key));
  };
 },[active,snapshot,stocks,daily,generation,reports]);
}
export type HealthLookup=ReturnType<typeof useHoldingHealth>;
const status={green:'正常',yellow:'觀察',red:'警戒',unknown:'資料不足'};
export function HoldingHealth({lookup,id,compact=false}:{lookup:HealthLookup;id:string;compact?:boolean}){
 const lights=lookup?.(id);
 if(!lights)return null;
 const rows=lights.map(({name,tone,reason})=><span key={name} className="health-item" data-tone={tone}
  title={reason} aria-label={name+' '+status[tone]+' '+reason}>
  <i aria-hidden="true"/><b>{compact?name[0]:name+' · '+status[tone]}</b>{!compact&&<span>{reason}</span>}
 </span>);
 return compact?<span className="health-mini">{rows}</span>:
  <section className="health-card"><h2>持股健檢</h2>{rows}</section>;
}
