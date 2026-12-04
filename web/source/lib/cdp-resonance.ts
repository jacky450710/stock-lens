import {cdpLevels} from './decision-scoring';
import {quoteTick} from './price-format';
import {assertIntradayPublication,type HourBar} from './intraday-candles';
import {resolveStockData} from './stock-resolved';
import {latestCompletedDate,validDate} from './data-integrity';
import {taipeiDate} from './live-market';
export const RESONANCE_VERSION='premium-cdp-60m-v28-1';
/** Conservative V1 parameters, not backtested optimal parameters. */
export const RESONANCE_CONFIG=Object.freeze({maPeriods:[5,10,20,60] as const,pivotLeft:2,pivotRight:2,atrPeriod:14,atrMultiplier:.2,minTicks:1,maxPercent:.008,maxZoneTolerance:2,confirmationCloses:2,maxBars:2000});
export type CdpKey='AL'|'NL'|'CDP'|'NH'|'AH';
export const CDP_KEYS:CdpKey[]=['AL','NL','CDP','NH','AH'];
export type CdpCloseReference={symbol:string;sourceTradeDate:string;ohlc:{open?:number;high:number;low:number;close:number;volume?:number};levels:Record<CdpKey,number>;calculationVersion:string};
export type CdpReference=CdpCloseReference&{applicableTradeDate:string};
export type Pivot={pivotTime:string;confirmedAt:string;price:number;type:'high'|'low';sourceDataVersion:string};
export type Evidence={id:string;group:'cdp'|'ma'|'pivot';label:string;price:number;availableAt:string;pivot?:Pivot;period?:number};
export type ZoneEvent={type:string;time:string;close:number;lowerBound:number;upperBound:number};
export type ResonanceZone={zoneId:string;symbol:string;applicableTradeDate:string;anchorCdpLevel:CdpKey;anchorCdpPrice:number;anchorMa:string|null;anchorMaPrice:number|null;lowerBound:number;upperBound:number;evidence:Evidence[];evidenceGroupCount:number;strength:'強共振'|'中度共振';direction:string;lifecycleStatus:string;createdAt:string;lastConfirmedAt:string|null;sourceVersion:string;tolerance:number;events:ZoneEvent[];priceConfirmation:{completedCloses:number;volumeRatio:number|null};maSlope:number|null};
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const trusted=(s:any)=>s?.validation?.valid===true&&!s.validation.publicationFailed;
function cdpFromBar(symbol:string,bar:any):CdpCloseReference|null{
 const levels=cdpLevels(bar);
 if(!levels||!validDate(bar.date)||bar.low<=0||bar.close<bar.low||bar.close>bar.high)return null;
 return {symbol,sourceTradeDate:bar.date,ohlc:{open:bar.open,high:bar.high,low:bar.low,close:bar.close,volume:bar.volume},levels,calculationVersion:'existing-cdp-hl2c-v1'};
}

/** Use the latest verified daily close, without guessing a date for the next session. */
export function resolveNextCdpReference(input:any,asOf=new Date()):CdpCloseReference|null{
 const data=resolveStockData(input);
 if(!trusted(data.resolvedPriceSeries)||!Array.isArray(data.bars))return null;
 const cutoff=latestCompletedDate(asOf);
 const bar=data.bars.findLast((b:any)=>b&&b.date<=cutoff&&!b.provisional&&b.completeness!=='partial'&&b.hasTrade!==false&&b.quoteType!=='indicative-reference');
 return cdpFromBar(String(data.id),bar);
}

export function resolveCdpReference(input:any,asOf=new Date()):CdpReference|null {
 const data=resolveStockData(input),date=data.daily?.date||data.quote?.tradeDate;
 if(!trusted(data.resolvedPriceSeries)||!trusted(data.resolvedQuoteData)||!/^\d{4}-\d{2}-\d{2}$/.test(date||'')||date>taipeiDate(asOf))return null;
 const bar=data.bars.findLast((b:any)=>b.date<date&&!b.provisional),reference=cdpFromBar(String(data.id),bar);
 return reference?{...reference,applicableTradeDate:date}:null;
}
export function hourlyIndicators(bars:HourBar[]){
 const ma=Object.fromEntries(RESONANCE_CONFIG.maPeriods.map(period=>{let sum=0;return ['MA'+period,bars.map((b,i)=>{sum+=b.close;if(i>=period)sum-=bars[i-period].close;return i>=period-1?sum/period:null;})];})) as Record<string,(number|null)[]>;
 const tr=bars.map((b,i)=>i?Math.max(b.high-b.low,Math.abs(b.high-bars[i-1].close),Math.abs(b.low-bars[i-1].close)):b.high-b.low);
 let sum=0;const atr=tr.map((v,i)=>{sum+=v;if(i>=RESONANCE_CONFIG.atrPeriod)sum-=tr[i-RESONANCE_CONFIG.atrPeriod];return i>=RESONANCE_CONFIG.atrPeriod-1?sum/RESONANCE_CONFIG.atrPeriod:null;});
 return {ma,atr};
}
export function detectConfirmedPivots(bars:HourBar[],asOf:string,sourceDataVersion:string,left=RESONANCE_CONFIG.pivotLeft,right=RESONANCE_CONFIG.pivotRight):Pivot[]{
 const b=bars.filter(r=>!r.provisional&&r.completeness==='complete'&&r.endTime<=asOf),out:Pivot[]=[];
 for(let i=left;i<b.length-right;i++)for(const type of ['high','low'] as const){const price=b[i][type],neighbors=[...b.slice(i-left,i),...b.slice(i+1,i+right+1)];if(neighbors.every(r=>type==='high'?price>r.high:price<r.low))out.push({pivotTime:b[i].startTime,confirmedAt:b[i+right].endTime,price,type,sourceDataVersion});}
 return out;
}
export function calculateResonanceTolerance(referencePrice:number,atr:number|null,symbol:string,config=RESONANCE_CONFIG){
 if(!finite(referencePrice)||referencePrice<=0||!finite(atr)||atr<0)return null;
 const tick=quoteTick(referencePrice,symbol),minimum=config.minTicks*tick,maximum=config.maxPercent*referencePrice;
 if(maximum<minimum)return null;
 // Floor the volatility component to an executable tick; never enlarge the cap.
 return Math.max(minimum,Math.floor(Math.min(maximum,config.atrMultiplier*atr)/tick+1e-9)*tick);
}
const tickFloor=(p:number,symbol:string)=>Number((Math.floor(p/quoteTick(p,symbol)+1e-8)*quoteTick(p,symbol)).toFixed(4));
const tickCeil=(p:number,symbol:string)=>Number((Math.ceil(p/quoteTick(p,symbol)-1e-8)*quoteTick(p,symbol)).toFixed(4));
function makeZone(ref:CdpReference,keys:CdpKey[],technical:Evidence[],tolerance:number,time:string,sourceVersion:string):ResonanceZone|null {
 const evidence=[...keys.map(key=>({id:'cdp:'+key,group:'cdp' as const,label:key,price:ref.levels[key],availableAt:ref.applicableTradeDate+'T01:00:00.000Z'})),...technical];
 const main=technical.filter(e=>e.group==='ma').sort((a,b)=>(b.period||0)-(a.period||0))[0],anchor=keys.slice().sort((a,b)=>Math.abs(ref.levels[a]-(main?.price??ref.levels.CDP))-Math.abs(ref.levels[b]-(main?.price??ref.levels.CDP)))[0];
 const lo=Math.min(...evidence.map(e=>e.price)),hi=Math.max(...evidence.map(e=>e.price));
 if(hi-lo>RESONANCE_CONFIG.maxZoneTolerance*tolerance+1e-8)return null;
 let lowerBound=tickFloor(lo-tolerance*.15,ref.symbol),upperBound=tickCeil(hi+tolerance*.15,ref.symbol);
 if(upperBound-lowerBound>RESONANCE_CONFIG.maxZoneTolerance*tolerance+quoteTick(ref.levels[anchor],ref.symbol)){lowerBound=tickFloor(lo,ref.symbol);upperBound=tickCeil(hi,ref.symbol);}
 const groups=new Set(evidence.map(e=>e.group));if(groups.size<2)return null;
 return {zoneId:[ref.symbol,ref.applicableTradeDate,keys.slice().sort().join('-'),time].join(':'),symbol:ref.symbol,applicableTradeDate:ref.applicableTradeDate,anchorCdpLevel:anchor,anchorCdpPrice:ref.levels[anchor],anchorMa:main?.label||null,anchorMaPrice:main?.price??null,lowerBound,upperBound,evidence,evidenceGroupCount:groups.size,strength:groups.size===3&&technical.some(e=>e.period===60)?'強共振':'中度共振',direction:'測試中',lifecycleStatus:'形成中',createdAt:time,lastConfirmedAt:null,sourceVersion,tolerance,events:[],priceConfirmation:{completedCloses:0,volumeRatio:null},maSlope:null};
}
export function formResonanceZones(ref:CdpReference,ma:Record<string,number|null>,pivots:Pivot[],atr:number|null,time:string,sourceVersion:string){
 const technical:Evidence[]=[...Object.entries(ma).filter(([,v])=>finite(v)).map(([label,price])=>({id:label,group:'ma' as const,label,price:price!,period:Number(label.slice(2)),availableAt:time})),...pivots.filter(p=>p.confirmedAt<=time).map(p=>({id:p.type+':'+p.pivotTime,group:'pivot' as const,label:p.type==='high'?'前高':'前低',price:p.price,availableAt:p.confirmedAt,pivot:p}))];
 const candidates:ResonanceZone[]=[];
 for(const key of CDP_KEYS){const tolerance=calculateResonanceTolerance(ref.levels[key],atr,ref.symbol);if(tolerance===null)continue;const near=technical.filter(e=>Math.abs(e.price-ref.levels[key])<=tolerance+1e-8),zone=makeZone(ref,[key],near,tolerance,time,sourceVersion);if(zone)candidates.push(zone);}
 const zones:ResonanceZone[]=[],rejected:string[]=[];
 for(const candidate of candidates.sort((a,b)=>b.evidenceGroupCount-a.evidenceGroupCount||a.lowerBound-b.lowerBound)){
  const overlaps=zones.filter(z=>candidate.lowerBound<=z.upperBound&&candidate.upperBound>=z.lowerBound);
  if(!overlaps.length){zones.push(candidate);continue;}
  const all=[candidate,...overlaps],keys=[...new Set(all.flatMap(z=>z.evidence.filter(e=>e.group==='cdp').map(e=>e.label as CdpKey)))],ev=[...new Map(all.flatMap(z=>z.evidence.filter(e=>e.group!=='cdp')).map(e=>[e.id,e])).values()];
  const merged=makeZone(ref,keys,ev,Math.max(...all.map(z=>z.tolerance)),time,sourceVersion);
  if(merged){for(const z of overlaps)zones.splice(zones.indexOf(z),1);zones.push(merged);}else rejected.push('OVERLAP_EXCEEDS_BOUNDED_CLUSTER:'+candidate.anchorCdpLevel);
 }
 return {zones:zones.sort((a,b)=>a.lowerBound-b.lowerBound),rejected};
}
export function advanceZone(zone:ResonanceZone,bar:HourBar,previousClose:number|null,slope:number|null,volumeRatio:number|null):ResonanceZone {
 if(bar.provisional||bar.completeness!=='complete'||bar.tradeDate!==zone.applicableTradeDate||bar.endTime<=zone.createdAt)return zone;
 const z={...zone,events:[...zone.events],priceConfirmation:{...zone.priceConfirmation,volumeRatio},maSlope:slope},tick=quoteTick(bar.close,z.symbol),above=bar.close>z.upperBound+tick/2,below=bar.close<z.lowerBound-tick/2;
 const event=(type:string)=>{z.events.push({type,time:bar.endTime,close:bar.close,lowerBound:z.lowerBound,upperBound:z.upperBound});};
 const pending=z.events.findLast(e=>e.type==='突破待確認'||e.type==='跌破待確認');
 if(pending){const up=pending.type==='突破待確認';z.priceConfirmation.completedCloses=(up&&above||!up&&below)?z.priceConfirmation.completedCloses+1:0;
  const retest=bar.endTime>pending.time&&(up?bar.low<=z.upperBound+tick&&above:bar.high>=z.lowerBound-tick&&below);
  if(retest&&z.priceConfirmation.completedCloses>=RESONANCE_CONFIG.confirmationCloses&&(slope===null|| (up?slope>=-tick:slope<=tick))){z.lifecycleStatus='回測確認';z.direction=up?'可能轉為支撐':'可能轉為壓力';z.lastConfirmedAt=bar.endTime;if(!z.events.some(e=>e.type===z.direction))event(z.direction);}
  else if(up&&below||!up&&above){z.lifecycleStatus='失效或重建';z.direction='角色待重建';event('假突破／反向穿越');}
  else if(z.lifecycleStatus!=='回測確認'){z.lifecycleStatus='突破／跌破待確認';z.direction=up?'突破待確認':'跌破待確認';}
 }else if(previousClose!==null&&(above&&previousClose<=z.upperBound+tick/2||below&&previousClose>=z.lowerBound-tick/2)){
  z.lifecycleStatus='突破／跌破待確認';z.direction=above?'突破待確認':'跌破待確認';z.priceConfirmation.completedCloses=1;event(z.direction);
 }else{z.direction=above?'觀察支撐':below?'觀察壓力':'測試中';z.lifecycleStatus=above||below?'形成中':'接近測試';}
 return z;
}
export function strengtheningStage(zones:ResonanceZone[],pivots:Pivot[],ma:Record<string,(number|null)[]>,bars:HourBar[]){
 const lows=pivots.filter(p=>p.type==='low').slice(-3),highs=pivots.filter(p=>p.type==='high').slice(-3),n=bars.length-1,m60=ma.MA60?.[n],before=ma.MA60?.[n-1];
 if(!finite(m60)||!finite(before)||lows.length<2||!highs.length)return {stage:null,label:'三階段資料不足',reason:'需要 MA60、至少兩個已確認低點與一個高點。'};
 const close=bars[n].close,tick=quoteTick(close,bars[n].symbol),rising=lows.at(-1)!.price>lows.at(-2)!.price,shortUp=['MA5','MA10'].every(k=>finite(ma[k][n])&&finite(ma[k][n-1])&&ma[k][n]!>ma[k][n-1]!);
 if(zones.some(z=>z.direction==='可能轉為支撐')&&m60>=before-tick)return {stage:3,label:'第三階段：突破確認',reason:'已完成 K 棒突破後回測，MA60 走平或上彎；仍觀察後續守穩。'};
 if(rising&&shortUp&&close>=m60)return {stage:2,label:'第二階段：結構改善',reason:'已確認低點抬高、MA5／MA10 轉強，並收復 MA60。'};
 const converging=finite(ma.MA5[n])&&finite(ma.MA10[n])&&finite(ma.MA5[n-1])&&finite(ma.MA10[n-1])&&Math.abs(ma.MA5[n]!-ma.MA10[n]!)<=Math.abs(ma.MA5[n-1]!-ma.MA10[n-1]!);
 if(lows.at(-1)!.price>=lows.at(-2)!.price-tick&&converging&&zones.some(z=>close>=z.lowerBound-z.tolerance&&close<=z.upperBound+z.tolerance))return {stage:1,label:'第一階段：止跌觀察',reason:'低點暫未明顯破低、短均線收斂且接近共振區，持續觀察。'};
 return {stage:0,label:'結構持續觀察',reason:'有效資料尚未同時符合三階段條件。'};
}
export function buildCdpResonance(ref:CdpReference|null,snapshot:any,asOf=new Date()){
 const empty={version:RESONANCE_VERSION,reference:ref,status:'unavailable',reason:'目前沒有可驗證的 60 分 K。',bars:[] as HourBar[],provisionalBars:[] as HourBar[],ma:{} as Record<string,(number|null)[]>,pivots:[] as Pivot[],zones:[] as ResonanceZone[],history:[] as ResonanceZone[],rejected:[] as string[],stage:{stage:null as number|null,label:'三階段資料不足',reason:'需要可信的 60 分資料。'},dataDate:null as string|null,sourceVersion:null as string|null,availableMa:[] as string[]};
 const calculated=ref?cdpLevels(ref.ohlc):null;
 if(!ref||!calculated||!validDate(ref.sourceTradeDate)||!validDate(ref.applicableTradeDate)||ref.sourceTradeDate>=ref.applicableTradeDate||ref.applicableTradeDate>taipeiDate(asOf)||ref.ohlc.low<=0||ref.ohlc.high<Math.max(ref.ohlc.low,ref.ohlc.close)||ref.ohlc.low>ref.ohlc.close||!/^\d{4,6}$/.test(ref.symbol)||CDP_KEYS.some(k=>!finite(ref.levels[k])||Math.abs(ref.levels[k]-calculated[k])>1e-8))return {...empty,reason:'缺少前一有效交易日的可信日 K，暫不建立共振。'};
 if(!trusted(snapshot)||snapshot.symbol!==ref.symbol||snapshot.bars?.length>RESONANCE_CONFIG.maxBars)return empty;
 const eligible=snapshot.bars?.filter((b:HourBar)=>b.endTime<=asOf.toISOString()&&!b.provisional&&b.completeness==='complete')||[];
 if(!eligible.length)return {...empty,reason:'尚無已完成且完整的 60 分 K；未完成 K 棒不確認訊號。'};
 const filtered={...snapshot,bars:eligible,dataDate:eligible.at(-1).tradeDate};
 try{if(snapshot.intervalMinutes===15)throw Error('CDP_REQUIRES_60M');assertIntradayPublication(filtered,undefined,asOf);}catch{return {...empty,reason:'60 分資料未通過既有驗證。'};}
 if(eligible.at(-1).tradeDate!==ref.applicableTradeDate)return {...empty,dataDate:eligible.at(-1).tradeDate,reason:`60 分資料截至 ${eligible.at(-1).tradeDate}，與 CDP 適用日 ${ref.applicableTradeDate} 不同，暫不跨日共振。`};
 const bars:HourBar[]=eligible.filter((b:HourBar)=>b.tradeDate<=ref.applicableTradeDate),indicators=hourlyIndicators(bars),sourceVersion=snapshot.sourceDataVersion||snapshot.fetchedAt||snapshot.source+':'+bars.at(-1)!.endTime,allPivots=detectConfirmedPivots(bars,asOf.toISOString(),sourceVersion),history:ResonanceZone[]=[],rejected:string[]=[];let zones:ResonanceZone[]=[];
 for(let i=0;i<bars.length;i++){const bar=bars[i];if(bar.tradeDate!==ref.applicableTradeDate)continue;const mas=Object.fromEntries(Object.entries(indicators.ma).map(([k,v])=>[k,v[i]])),pivots=(['high','low'] as const).flatMap(type=>allPivots.filter(p=>p.type===type&&p.confirmedAt<=bar.endTime).slice(-3)),formed=formResonanceZones(ref,mas,pivots,indicators.atr[i],bar.endTime,sourceVersion);rejected.push(...formed.rejected);
  const next:ResonanceZone[]=[];
  for(const candidate of formed.zones){const old=zones.find(z=>z.anchorMa===candidate.anchorMa&&z.evidence.map(e=>e.id).sort().join()===candidate.evidence.map(e=>e.id).sort().join()&&z.evidence.filter(e=>e.group==='cdp').map(e=>e.id).sort().join()===candidate.evidence.filter(e=>e.group==='cdp').map(e=>e.id).sort().join()&&Math.abs(z.anchorCdpPrice-candidate.anchorCdpPrice)<=z.tolerance&&candidate.evidence.filter(e=>e.group!=='cdp').every(e=>e.price>=z.lowerBound-z.tolerance*.25&&e.price<=z.upperBound+z.tolerance*.25));
   if(old){const key=old.anchorMa||'MA60',arr=indicators.ma[key],slope=finite(arr?.[i])&&finite(arr?.[i-1])?arr[i]!-arr[i-1]!:null,avg=bars.slice(Math.max(0,i-20),i).reduce((s,b)=>s+b.volume,0)/Math.min(20,i);const updated=advanceZone(old,bar,bars[i-1]?.close??null,slope,avg>0?bar.volume/avg:null);if(updated.lifecycleStatus==='失效或重建'){history.push(updated);next.push(candidate);}else next.push(updated);
   }else{const close=bar.close;next.push({...candidate,direction:close>candidate.upperBound?'觀察支撐':close<candidate.lowerBound?'觀察壓力':'測試中',lifecycleStatus:close>=candidate.lowerBound&&close<=candidate.upperBound?'接近測試':'形成中'});}
  }
  for(const old of zones)if(!next.some(z=>z.zoneId===old.zoneId)&&!history.some(z=>z.zoneId===old.zoneId))history.push({...old,lifecycleStatus:'失效或重建'});zones=next;
 }
 const pivots=allPivots.filter(p=>p.confirmedAt<=bars.at(-1)!.endTime).filter(p=>allPivots.filter(q=>q.type===p.type).slice(-3).includes(p)),availableMa=Object.entries(indicators.ma).filter(([,v])=>finite(v.at(-1))).map(([k])=>k),complete=availableMa.includes('MA60')&&snapshot.validation.complete===true&&!snapshot.stale&&snapshot.bars.every((b:HourBar)=>b.completeness==='complete');
 return {...empty,status:complete?'complete':'partial',reason:availableMa.includes('MA60')?'僅使用已完成 60 分 K；共振為觀察條件，並非交易訊號。':'MA60 資料不足，僅顯示現有均線的有限共振。',bars,provisionalBars:snapshot.bars.filter((b:HourBar)=>b.provisional&&b.tradeDate===ref.applicableTradeDate&&b.startTime<=asOf.toISOString()&&(()=>{try{assertIntradayPublication({...snapshot,bars:[b],dataDate:b.tradeDate},undefined,asOf);return true}catch{return false}})()),ma:indicators.ma,pivots,zones,history,rejected:[...new Set(rejected)],stage:strengtheningStage(zones,pivots,indicators.ma,bars),dataDate:bars.at(-1)!.tradeDate,sourceVersion,availableMa};
}
export type ResonanceModel=ReturnType<typeof buildCdpResonance>;
