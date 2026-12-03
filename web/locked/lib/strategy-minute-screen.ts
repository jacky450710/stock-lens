'use client';

import {useEffect,useState} from 'react';
import {cachedIntraday,requestIntraday} from './intraday-client-cache';
import {completedScreenCandles} from './intraday-candles';
import {backgroundController,useDetailPriority} from './stock-detail-priority';
import type {ScoreTarget} from './decision-score-client';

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
 if(close===null||periods.some(period=>ma[period]===null))return 'insufficient';
 return periods.every(period=>{
  const average=ma[period]!;
  return average-close<=4*Number.EPSILON*Math.max(close,average);
 })?'match':'below';
}

type MinuteEntry={value:MinuteReading|null;at:number};
const results=new Map<string,MinuteEntry>();
// Two lanes also cover overlapping batches during a filter change or tab switch.
const lanes=[Promise.resolve(),Promise.resolve()];
let laneCursor=0;
const cacheKey=(target:ScoreTarget,frame:MinuteFrame,generation:string)=>
 JSON.stringify([generation,target.market,target.symbol,target.quoteDate||'',frame]);
function remember(key:string,value:MinuteReading|null){
 results.delete(key);
 results.set(key,{value,at:Date.now()});
 if(results.size>256)results.delete(results.keys().next().value!);
}

async function loadMinuteReading(target:ScoreTarget,frame:MinuteFrame,generation:string,signal:AbortSignal){
 const key=cacheKey(target,frame,generation),retained=results.get(key);
 if(signal.aborted||retained&&Date.now()-retained.at<(retained.value?300_000:60_000))return;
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
 const request=new AbortController(),abort=()=>request.abort();
 signal.addEventListener('abort',abort,{once:true});
 const timeout=setTimeout(abort,12000);
 try{
  // Data-backed 5m comes from the existing gated fine-interval provider.
  // The existing 60m reader aggregates published 15m bars when native 60m is absent.
  const snapshot=await requestIntraday(target.symbol,frame,false,undefined,
   request.signal,frame!==5,false,target.quoteDate);
  const reading=evaluate(snapshot);
  if(reading&&(!best||reading.date>best.date||reading.date===best.date&&reading.samples>=best.samples))best=reading;
 }catch{/* A trusted partial cache can still satisfy the shorter windows. */}
 finally{clearTimeout(timeout);signal.removeEventListener('abort',abort);}
 if(!signal.aborted)remember(key,best);
}

function enqueue(target:ScoreTarget,frame:MinuteFrame,generation:string,signal:AbortSignal){
 const index=laneCursor++%lanes.length;
 const task=lanes[index].then(()=>loadMinuteReading(target,frame,generation,signal));
 lanes[index]=task.catch(()=>{if(!signal.aborted)remember(cacheKey(target,frame,generation),null);});
 return lanes[index];
}

/** Targets must have passed the selected strategy, chips, daily averages and score bands. */
export function useStrategyMinuteReads(targets:ScoreTarget[],frame:MinuteFrame|0,generation:string){
 const priority=useDetailPriority();
 const [,render]=useState(0);
 const serialized=JSON.stringify(targets);
 useEffect(()=>{
  if(!frame||!generation||priority)return;
  const batch:ScoreTarget[]=JSON.parse(serialized);
  if(!batch.length)return;
  const controller=backgroundController();
  let cursor=0;
  async function next(){
   while(!controller.signal.aborted&&cursor<batch.length){
    await enqueue(batch[cursor++],frame as MinuteFrame,generation,controller.signal);
    if(!controller.signal.aborted)render(version=>version+1);
   }
  }
  void Promise.all(lanes.map(()=>next()));
  return ()=>controller.abort();
 },[serialized,frame,generation,priority]);
 return (target:ScoreTarget)=>frame?results.get(cacheKey(target,frame,generation))?.value:undefined;
}
