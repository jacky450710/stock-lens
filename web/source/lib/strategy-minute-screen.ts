'use client';

import {useEffect,useMemo,useState} from 'react';
import {cachedIntraday,requestIntraday} from './intraday-client-cache';
import {completedScreenCandles} from './intraday-candles';
import {withRequestTimeout} from './request-timeout';
import {backgroundController,useDetailPriority} from './stock-detail-priority';
import {queueDecisionScore,readDecisionScore,restoreDecisionScores,type ScoreTarget} from './decision-score-client';

export type MinuteFrame=5|15|60;
export const minutePeriods=[5,10,20] as const;
export type MinutePeriod=typeof minutePeriods[number];
type MinuteReading={date:string;samples:number;close:number|null;ma:Record<MinutePeriod,number|null>};
type MinuteStatus='match'|'below'|'insufficient'|'unavailable'|'pending';

export function summarizeStrategyMinutes(snapshot:any,frame:MinuteFrame,quoteDate?:string):MinuteReading|null{
 try{
  const bars=completedScreenCandles(snapshot,frame),last=bars.at(-1);
  const date=last?.tradeDate||snapshot.dataDate;
  if(quoteDate&&date<quoteDate)return null;
  const mean=(period:MinutePeriod)=>bars.length>=period?bars.slice(-period).reduce((sum,bar)=>sum+bar.close,0)/period:null;
  return {date,samples:bars.length,close:last?.close??null,ma:{5:mean(5),10:mean(10),20:mean(20)}};
 }catch{return null;}
}

export function minuteFilterStatus(reading:MinuteReading|null|undefined,periods:MinutePeriod[]):MinuteStatus{
 if(reading===undefined)return 'pending';
 if(!reading)return 'unavailable';
 const {close,ma}=reading;
 if(close===null||!Number.isFinite(close)||periods.some(period=>!Number.isFinite(ma?.[period])))return 'insufficient';
 return periods.every(period=>{
  const average=ma[period]!;
  return average-close<=4*Number.EPSILON*Math.max(close,average);
 })?'match':'below';
}

const results=new Map<string,MinuteReading|null>();
// Two lanes also cover overlapping batches during a filter change or tab switch.
const lanes=[Promise.resolve(),Promise.resolve()];
let laneCursor=0;
const cacheKey=(target:ScoreTarget,frame:MinuteFrame,generation:string)=>
 JSON.stringify([generation,target.market,target.symbol,target.quoteDate||'',frame]);
function remember(key:string,value:MinuteReading|null){
 results.delete(key);
 results.set(key,value);
 if(results.size>9000)results.delete(results.keys().next().value!);
}

async function loadMinuteReading(target:ScoreTarget,frame:MinuteFrame,generation:string,signal:AbortSignal){
 const key=cacheKey(target,frame,generation);
 if(signal.aborted||results.has(key))return;
 const market=target.market==='TPEx'?'上櫃':'上市';
 const evaluate=(value:any)=>value?.symbol===target.symbol&&value.market===market
  ?summarizeStrategyMinutes(value,frame,target.quoteDate):null;
 const compatible:MinuteFrame[]=frame===5?[5]:frame===15?[15,5]:[60,15,5];
 let best:MinuteReading|null=null;
 for(const interval of compatible){
  const candidate=evaluate(await cachedIntraday(target.symbol,interval));
  if(signal.aborted)return;
  if(candidate&&(!best||candidate.date>best.date||candidate.date===best.date&&candidate.samples>best.samples))best=candidate;
 }
 if(best?.ma[20]!=null){remember(key,best);return;}
 if(frame===5)await waitForFineRequest(signal);
 if(signal.aborted)return;
 try{
  // Data-backed 5m comes from the existing gated fine-interval provider.
  // The existing 60m reader aggregates published 15m bars when native 60m is absent.
  const snapshot=await withRequestTimeout(12000,requestSignal=>requestIntraday(target.symbol,frame,false,undefined,
   requestSignal,frame!==5,false,target.quoteDate),signal);
  const reading=evaluate(snapshot);
  if(reading&&(!best||reading.date>best.date||reading.date===best.date&&reading.samples>=best.samples))best=reading;
 }catch{/* A trusted partial cache can still satisfy the shorter windows. */}
 if(!signal.aborted)remember(key,best);
}

function enqueue(target:ScoreTarget,frame:MinuteFrame,generation:string,signal:AbortSignal){
 const index=laneCursor++%lanes.length;
 const task=lanes[index].then(()=>loadMinuteReading(target,frame,generation,signal));
 lanes[index]=task.catch(()=>{if(!signal.aborted)remember(cacheKey(target,frame,generation),null);});
 return lanes[index];
}

let nextFineRequest=0;
async function waitForFineRequest(signal:AbortSignal){
 while(!signal.aborted){
  const delay=nextFineRequest-Date.now();
  // The shared Yahoo fallback allows 20 new symbols per minute.
  if(delay<=0){nextFineRequest=Date.now()+3200;return;}
  await new Promise<void>(resolve=>{
   const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',finish);resolve();};
   const timer=setTimeout(finish,delay);
   signal.addEventListener('abort',finish,{once:true});
  });
 }
}

export type ScoreRange=readonly [number,number];
export function scoreWithinRanges(value:number|undefined,ranges:readonly ScoreRange[]){
 return !ranges.length||typeof value==='number'&&Number.isFinite(value)&&ranges.some(([min,max])=>value>=min&&value<=max);
}

/** Scan only the prefiltered candidate list. Shared lanes allow one daily and two minute reads. */
export function useStrategyScan(targets:ScoreTarget[],config:{
 generation:string;tradeDate:string;frame:MinuteFrame|0;ranges:ScoreRange[];paused:boolean;
}){
 const {generation,tradeDate,frame,paused}=config;
 const priority=useDetailPriority();
 const [hidden,setHidden]=useState(false);
 const [,render]=useState(0);
 const serialized=useMemo(()=>JSON.stringify(targets),[targets]);
 const rangeKey=JSON.stringify(config.ranges);
 useEffect(()=>{
  const update=()=>setHidden(document.hidden);
  update();
  document.addEventListener('visibilitychange',update);
  return ()=>document.removeEventListener('visibilitychange',update);
 },[]);
 useEffect(()=>{
  if(!generation)return;
  const batch:ScoreTarget[]=JSON.parse(serialized);
  const session={generation,tradeDate};
  if(!batch.length||paused||priority||hidden||document.hidden)return;
  const ranges:ScoreRange[]=JSON.parse(rangeKey);
  const controller=backgroundController(),{signal}=controller;
  let cursor=0;
  let repaint:ReturnType<typeof setTimeout>|undefined;
  const flush=()=>{
   clearTimeout(repaint);
   repaint=undefined;
   if(!signal.aborted)render(version=>version+1);
  };
  async function next(){
   while(!signal.aborted&&cursor<batch.length){
    const target=batch[cursor++];
    let updated=false;
    if(readDecisionScore(target,session)===undefined){
     await queueDecisionScore(target,session,signal);
     updated=true;
    }
    if(signal.aborted)return;
    const score=readDecisionScore(target,session);
    if(frame&&scoreWithinRanges(score?.value,ranges)&&!results.has(cacheKey(target,frame,generation))){
     await enqueue(target,frame,generation,signal);
     updated=true;
    }
    if(updated&&!signal.aborted&&repaint===undefined)repaint=setTimeout(flush,500);
   }
  }
  void restoreDecisionScores(batch,session).then(restored=>{
   if(restored)flush();
   return Promise.all([next(),next(),next()]);
  }).finally(()=>{
   if(repaint!==undefined)flush();
   controller.abort();
  });
  return ()=>{clearTimeout(repaint);controller.abort();};
 },[serialized,rangeKey,frame,generation,tradeDate,paused,priority,hidden]);
 return {
  suspended:paused||!!priority||hidden,
  readScore:(target:ScoreTarget)=>readDecisionScore(target,{generation,tradeDate}),
  readMinute:(target:ScoreTarget)=>frame?results.get(cacheKey(target,frame,generation)):undefined,
 };
}
