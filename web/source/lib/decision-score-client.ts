'use client';

import {useEffect,useState} from 'react';
import type {Bar} from './analysis';
import type {MarketName} from './today-dashboard-model';
import {cachedCanonicalBars} from './canonical-screen-history';
import {dailyHistoryDisk} from './nas-analytics-disk';
import {readApiJson} from './client-api-error';
import {withRequestTimeout} from './request-timeout';
import {backgroundController,useDetailPriority} from './stock-detail-priority';
import {stockDecisionScore,stockRuleDiagnosis} from './stock-rule-diagnosis';

export const DECISION_SCORE_BATCH=12;
export type ScoreTarget={symbol:string;market:MarketName;quoteDate?:string};
type Score={value:number;date:string};
type DailyDisk={generationId:string|null;readAt:number;history:{symbol:string;raw:Bar[]}};
const scores=new Map<string,Score|null>();
const cacheLimit=2400;
const requestSpacing=900;
let queue=Promise.resolve(),nextRequestAt=0;

const scoreKey=(target:ScoreTarget,generation:string)=>JSON.stringify([generation,target.market,target.symbol,target.quoteDate||'']);
function remember(key:string,value:Score|null){
 scores.delete(key);
 scores.set(key,value);
 if(scores.size>cacheLimit)scores.delete(scores.keys().next().value!);
}
function compute(bars:Bar[],target:ScoreTarget):Score|null{
 const result=stockRuleDiagnosis(bars,target.symbol);
 const value=stockDecisionScore(result);
 return result&&value!==null&&(!target.quoteDate||result.date>=target.quoteDate)?{value,date:result.date}:null;
}

function waitForRequest(signal:AbortSignal){
 const delay=Math.max(0,nextRequestAt-Date.now());
 if(!delay||signal.aborted)return Promise.resolve();
 return new Promise<void>(resolve=>{
  const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',finish);resolve();};
  const timer=setTimeout(finish,delay);
  signal.addEventListener('abort',finish,{once:true});
 });
}

async function getScore(target:ScoreTarget,generation:string,signal:AbortSignal){
 const key=scoreKey(target,generation);
 if(signal.aborted||scores.has(key))return;
 try{
  const disk=await dailyHistoryDisk<DailyDisk>(target.market,target.symbol);
  if(signal.aborted)return;
  const diskBars=disk?.history?.symbol===target.symbol&&disk.generationId===generation&&Array.isArray(disk.history.raw)
   ?disk.history.raw:[];
  const fromDisk=compute(diskBars,target);
  const fromCanonical=fromDisk?null:compute(await cachedCanonicalBars(target.symbol,target.market),target);
  if(signal.aborted)return;
  if(fromDisk||fromCanonical){remember(key,fromDisk||fromCanonical);return;}
 }catch{
  if(signal.aborted)return;
 }

 // History GET follows existing admission checks and never records a member analysis.
 await waitForRequest(signal);
 if(signal.aborted)return;
 try{
  const query=new URLSearchParams({history:'1',id:target.symbol});
  const data=await withRequestTimeout(15000,requestSignal=>fetch('/api/stock?'+query,
   {method:'GET',cache:'no-store',signal:requestSignal}).then(readApiJson),signal);
  if(signal.aborted)return;
  const bars=data?.symbol===target.symbol&&Array.isArray(data.raw)?data.raw:[];
  remember(key,compute(bars,target));
 }catch(error){
  if(signal.aborted)return;
  const status=(error as {status?:number})?.status;
  if(status===429||status===503)nextRequestAt=Date.now()+5000;
  remember(key,null);
 }finally{
  nextRequestAt=Math.max(nextRequestAt,Date.now()+requestSpacing);
 }
}

function enqueueScore(target:ScoreTarget,generation:string,signal:AbortSignal){
 const task=queue.then(()=>getScore(target,generation,signal));
 queue=task.catch(()=>{});
 return queue;
}

/** Callers supply a bounded batch from the displayed list. The queue is shared across tabs. */
export function useDecisionScores(targets:ScoreTarget[],generation:string){
 const priority=useDetailPriority();
 const [,render]=useState(0);
 const list=JSON.stringify(Array.isArray(targets)?targets:[]);
 useEffect(()=>{
  if(priority||!generation)return;
  const batch:ScoreTarget[]=JSON.parse(list);
  if(!batch.length)return;
  const controller=backgroundController();
  void (async()=>{
   for(const target of batch){
    if(controller.signal.aborted)return;
    await enqueueScore(target,generation,controller.signal);
    if(!controller.signal.aborted)render(value=>value+1);
   }
  })();
  return ()=>controller.abort();
 },[list,generation,priority]);
 return (target:ScoreTarget)=>scores.get(scoreKey(target,generation));
}
