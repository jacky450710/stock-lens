'use client';

import {useEffect,useState} from 'react';
import type {Bar} from './analysis';
import type {MarketName} from './today-dashboard-model';
import {cachedCanonicalBars} from './canonical-screen-history';
import {dailyHistoryDisk} from './nas-analytics-disk';
import {readApiJson} from './client-api-error';
import {withRequestTimeout} from './request-timeout';
import {backgroundController,useDetailPriority} from './stock-detail-priority';
import {stockDecisionScore,stockRuleDiagnosis,type StockRuleResult} from './stock-rule-diagnosis';
import {validDate} from './data-integrity';

export const DECISION_SCORE_BATCH=12;
export type ScoreTarget={symbol:string;market:MarketName;quoteDate?:string;quotePrice?:number|null};
type Diagnosis=NonNullable<StockRuleResult>;
type Level=NonNullable<Diagnosis['support']>;
export type DecisionAssessment={value:number;date:string;verdict:Diagnosis['buying'];
 support:Level|null;resistance:Level|null;target:Level|null};
export type DecisionSession={generation:string;tradeDate:string};
type DailyDisk={generationId:string|null;readAt:number;history:{symbol:string;raw:Bar[]}};
const scores=new Map<string,{value:DecisionAssessment|null;generation:string}>();
const cacheLimit=4800;
const storagePrefix='stock-lens:decision:v1:';
let newestStoredDay='';
const requestSpacing=900;
let queue=Promise.resolve(),nextRequestAt=0;

const scoreKey=(target:ScoreTarget,session:DecisionSession)=>
 JSON.stringify([session.tradeDate||session.generation,target.market,target.symbol,expectedDate(target,session)]);
const storageKey=(target:ScoreTarget,day:string)=>storagePrefix+day+':'+target.market+':'+target.symbol;
const expectedDate=(target:ScoreTarget,session:DecisionSession)=>target.quoteDate||session.tradeDate;
const validLevel=(level:Level|null)=>
 level===null||typeof level?.price==='number'&&Number.isFinite(level.price)&&level.price>0&&typeof level.label==='string';

export function readDecisionScore(target:ScoreTarget,session:DecisionSession){
 const entry=scores.get(scoreKey(target,session));
 return entry?.value??(entry?.generation===session.generation?null:undefined);
}

function remember(target:ScoreTarget,session:DecisionSession,value:DecisionAssessment|null){
 const key=scoreKey(target,session);
 scores.delete(key);
 scores.set(key,{value,generation:session.generation});
 if(scores.size>cacheLimit)scores.delete(scores.keys().next().value!);
}

export function restoreDecisionScores(targets:ScoreTarget[],session:DecisionSession){
 const day=session.tradeDate;
 if(!validDate(day)||day<newestStoredDay)return false;
 let restored=false;
 try{
  if(day>newestStoredDay){
   for(let index=localStorage.length-1;index>=0;index--){
    const key=localStorage.key(index);
    if(key?.startsWith(storagePrefix)&&key.slice(storagePrefix.length,storagePrefix.length+10)<day)localStorage.removeItem(key);
   }
   newestStoredDay=day;
  }
  for(const target of targets){
   if(readDecisionScore(target,session)!==undefined)continue;
   const raw=localStorage.getItem(storageKey(target,day));
   if(!raw)continue;
   let value:DecisionAssessment;
   try{value=JSON.parse(raw);}catch{continue;}
   if(value?.date!==expectedDate(target,session)||!Number.isInteger(value.value)||value.value<0||value.value>100||
    !['偏多關注','觀望','保守看待'].includes(value.verdict||'')||
    !validLevel(value.support)||!validLevel(value.resistance)||!validLevel(value.target))continue;
   remember(target,session,value);
   restored=true;
  }
 }catch{/* In-memory results remain available when storage is disabled or full. */}
 return restored;
}

function saveAssessment(target:ScoreTarget,session:DecisionSession,value:DecisionAssessment|null){
 remember(target,session,value);
 if(!value||!validDate(session.tradeDate)||session.tradeDate<newestStoredDay||
  value.date!==expectedDate(target,session))return;
 try{localStorage.setItem(storageKey(target,session.tradeDate),JSON.stringify(value));}catch{}
}

function compute(bars:Bar[],target:ScoreTarget,session:DecisionSession):DecisionAssessment|null{
 const date=expectedDate(target,session);
 const quote=target.quoteDate&&typeof target.quotePrice==='number'&&target.quotePrice>0&&Number.isFinite(target.quotePrice)
  ?{price:target.quotePrice,date:target.quoteDate}:undefined;
 const result=stockRuleDiagnosis(bars,target.symbol,quote);
 const value=stockDecisionScore(result);
 if(!result||value===null||date&&result.date!==date)return null;
 const plan=result.plan;
 return {value,date:result.date,verdict:result.buying,support:result.support,resistance:result.resistance,
  target:plan?.target!=null?{price:plan.target,label:plan.targetBasis||''}:null};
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

async function getScore(target:ScoreTarget,session:DecisionSession,signal:AbortSignal){
 if(signal.aborted||readDecisionScore(target,session)!==undefined||restoreDecisionScores([target],session))return;
 try{
  const disk=await dailyHistoryDisk<DailyDisk>(target.market,target.symbol);
  if(signal.aborted)return;
  const diskBars=disk?.history?.symbol===target.symbol&&disk.generationId===session.generation&&Array.isArray(disk.history.raw)
   ?disk.history.raw:[];
  const fromDisk=compute(diskBars,target,session);
  const fromCanonical=fromDisk?null:compute(await cachedCanonicalBars(target.symbol,target.market),target,session);
  if(signal.aborted)return;
  if(fromDisk||fromCanonical){saveAssessment(target,session,fromDisk||fromCanonical);return;}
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
  saveAssessment(target,session,compute(bars,target,session));
 }catch(error){
  if(signal.aborted)return;
  const status=(error as {status?:number})?.status;
  if(status===429||status===503)nextRequestAt=Date.now()+(status===429?60_000:5000);
  remember(target,session,null);
 }finally{
  nextRequestAt=Math.max(nextRequestAt,Date.now()+requestSpacing);
 }
}

export function queueDecisionScore(target:ScoreTarget,session:DecisionSession,signal:AbortSignal){
 const task=queue.then(()=>getScore(target,session,signal));
 queue=task.catch(()=>{if(!signal.aborted)remember(target,session,null);});
 return queue;
}

/** The LINE import keeps manual batching and shares the trading-date cache and request lane. */
export function useDecisionScores(targets:ScoreTarget[],generation:string,tradeDate=''){
 const priority=useDetailPriority();
 const [,render]=useState(0);
 const list=JSON.stringify(Array.isArray(targets)?targets:[]);
 useEffect(()=>{
  const batch:ScoreTarget[]=JSON.parse(list);
  if(!generation||!batch.length)return;
  const session={generation,tradeDate};
  if(restoreDecisionScores(batch,session))render(version=>version+1);
  if(priority)return;
  const controller=backgroundController();
  void (async()=>{
   try{
    for(const target of batch){
     if(controller.signal.aborted)return;
     if(readDecisionScore(target,session)!==undefined)continue;
     await queueDecisionScore(target,session,controller.signal);
     if(!controller.signal.aborted)render(value=>value+1);
    }
   }finally{controller.abort();}
  })();
  return ()=>controller.abort();
 },[list,generation,tradeDate,priority]);
 return (target:ScoreTarget)=>readDecisionScore(target,{generation,tradeDate});
}
