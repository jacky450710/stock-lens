import type {Bar} from './analysis';
import {validDailyBar} from './canonical-daily';
import {validDate} from './data-integrity';
import {assertIntradayPublication,type HourBar} from './intraday-candles';
import {tdccValue,type TdccWeek} from './tdcc-holdings';
import {isoWeek} from './timeframes';
import {recentVolume} from './volume-comparison';

export type Direction='bull'|'bear';
type Category='chips'|'price'|'fundamentals';
export type BullBearCondition={id:string;category:Category;side:Direction;label:string;detail:string};
export const BULL_BEAR_CHECKS={chips:12,price:12,fundamentals:3};
type Flow={date:string;symbol?:string;id?:string;market?:string;foreign?:number|null;trust?:number|null;unit:string};
type DailyBar=Bar&{provisional?:boolean;hasTrade?:boolean;stale?:boolean;symbol?:string;market?:string};
type Revenue={month:string;revenue:number|null;yoy?:number|null;verified?:boolean};
type Changes={date:string;financeChange?:number|null;shortChange?:number|null};
export type BullBearInput={
 symbol:string;market:string;date:string;bars:DailyBar[];historyVerified:boolean;
 calendar?:string[];changePercent?:number|null;previousClose?:number|null;
 institution?:{generationId?:string;days?:Flow[];calendarDates?:string[];calendarVerified?:boolean};
 margin?:{tradeDate:string;marginChange?:number;shortChange?:number};marginGeneration?:string;marginChanges?:Changes|null;
 tdcc?:TdccWeek[]|null;intraday?:unknown[];revenue?:Revenue[];
};
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const number=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:2});
const lots=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:3,signDisplay:'exceptZero'});
const signed=(n:number,suffix='')=>(n>0?'+':'')+number.format(n)+suffix;
const priceChange=(now:number,before:number)=>100*(now/before-1);
const EPSILON=1e-8;

export function summarizeBullBear(conditions:readonly BullBearCondition[]){
 const bull=conditions.filter(row=>row.side==='bull').length,bear=conditions.length-bull,total=bull+bear;
 return {bull,bear,advantage:bull>bear?'bull':bear>bull?'bear':'even',
  bullShare:total?100*bull/total:0,bearShare:total?100*bear/total:0} as const;
}

function tailMove(input:BullBearInput){
 for(const result of input.intraday??[]){
  const data=result as {dataDate?:string;market?:string;symbol?:string;bars?:HourBar[]}|null;
  if(data?.dataDate!==input.date||data.symbol!==input.symbol||data.market!==input.market)continue;
  try{assertIntradayPublication(data);}catch{continue;}
  const end=(time:string)=>Date.parse(input.date+'T'+time+':00+08:00');
  const bars=data.bars!.filter(row=>row.tradeDate===input.date&&!row.provisional&&row.completeness==='complete');
  const start=bars.find(row=>Date.parse(row.endTime)===end('13:00'));
  const closed=bars.filter(row=>Date.parse(row.endTime)===end('13:30')).at(-1);
  if(start&&closed)return priceChange(closed.close,start.close);
 }
 return null;
}

function revenueMonth(month:string){
 const [year,m]=month.split('-').map(Number);
 return year*12+m-1;
}

export function stockBullBear(input:BullBearInput){
 const {date,market,symbol,institution,margin}=input;
 const conditions:BullBearCondition[]=[],coverage={chips:0,price:0,fundamentals:0};
 function add(id:string,category:Category,signal:number,label:string,detail:string){
  coverage[category]++;
  if(signal)conditions.push({id,category,side:signal>0?'bull':'bear',label,detail});
 }
 if(!validDate(date))return {conditions,coverage};
 const calendars=[institution?.calendarVerified?institution.calendarDates:undefined,input.calendar]
  .map(dates=>dates?.filter(d=>d<=date)??[]);
 const calendar=calendars.filter(days=>days.at(-1)===date&&days.every((d,i)=>validDate(d)&&(!i||d>days[i-1])))
  .sort((a,b)=>b.length-a.length)[0]??[];
 const flows=new Map<string,Flow>();
 const duplicates=new Set<string>();
 if(institution?.generationId)for(const row of institution.days??[]){
  if(!validDate(row.date)||row.date>date||row.unit!=='shares'||(row.symbol??row.id)!==symbol||row.market!==market)continue;
  if(flows.has(row.date))duplicates.add(row.date);
  flows.set(row.date,row);
 }
 for(const d of duplicates)flows.delete(d);
 const lot=(n:number)=>lots.format(n/1000)+' 張';
 for(const [key,label] of [['foreign','外資'],['trust','投信']] as const){
  const net=flows.get(date)?.[key];
  if(finite(net)&&Number.isSafeInteger(net)){
   add(key+'-day','chips',net,label+'當日'+(net>0?'買超':'賣超'),lot(net));
   const recent=calendar.slice(-5).map(d=>flows.get(d)?.[key]);
   if(recent.length===5&&recent.every((value):value is number=>Number.isSafeInteger(value))){
    const total=recent.reduce((sum,value)=>sum+value,0);
    add(key+'-5','chips',total,label+'近 5 日'+(total>0?'買超':'賣超'),lot(total));
   }
   if(Number.isSafeInteger(flows.get(calendar.at(-2)??'')?.[key])){
    let streak=0;
    for(const day of [...calendar].reverse()){
     const value=flows.get(day)?.[key];
     if(!net||!Number.isSafeInteger(value)||Math.sign(value!)!==Math.sign(net))break;
     streak++;
    }
    add(key+'-run','chips',streak>=2?net:0,label+(net>0?'連買':'連賣'),streak+' 個交易日');
   }
  }
 }

 const weeks=(input.tdcc??[]).filter(row=>row.date<=date&&validDate(row.date)).slice(-2);
 if(weeks.length===2&&isoWeek(weeks[0].date)!==isoWeek(weeks[1].date)&&
    Date.parse(weeks[1].date)-Date.parse(weeks[0].date)<=10*86400_000){
  const [prior,latest]=weeks,range=prior.date+' → '+latest.date;
  for(const [group,lots,label,direction] of [['gt',1000,'千張大戶',1],['gt',400,'400 張大戶',1],['lte',50,'50 張以下散戶',-1]] as const){
   const before=tdccValue(prior,group,lots,'ratio'),after=tdccValue(latest,group,lots,'ratio');
   if(!finite(before)||!finite(after))continue;
   const delta=after-before;
   add('tdcc-'+group+lots,'chips',Math.abs(delta)>EPSILON?delta*direction:0,label+(delta>0?'增加':'減少'),signed(delta,' 個百分點')+' · '+range);
  }
  if(Number.isSafeInteger(prior.totalHolders)&&Number.isSafeInteger(latest.totalHolders)){
   const delta=latest.totalHolders-prior.totalHolders;
   add('tdcc-holders','chips',-delta,'股東人數'+(delta>0?'增加':'減少'),signed(delta,' 人')+' · '+range);
  }
 }

 const todayMargin=margin?.tradeDate===date&&input.marginGeneration&&
  (!institution?.generationId||input.marginGeneration===institution.generationId)?margin:null;
 const otherMargin=input.marginChanges?.date===date?input.marginChanges:null;
 for(const [id,label,value] of [
  ['margin-change','融資',todayMargin?.marginChange??otherMargin?.financeChange],
  ['short-change','融券',todayMargin?.shortChange??otherMargin?.shortChange],
 ] as const){
  if(finite(value)&&Number.isSafeInteger(value))add(id,'chips',-value,label+(value>0?'增加':'減少'),signed(value,' 張')+' · 當日變動');
 }

 if(finite(input.changePercent)){
  const pct=input.changePercent;
  add('change','price',Math.abs(pct)>3?pct:0,pct>0?'今日漲幅超過 3%':'今日跌幅超過 3%',signed(pct,'%'));
 }
 const tail=tailMove(input);
 if(tail!==null)add('tail','price',Math.abs(tail)+EPSILON>=2?tail:0,tail>0?'尾盤急拉':'尾盤急殺',signed(tail,'%')+' · 13:00 至 13:30');

 const revenues=new Map<number,Revenue>();
 for(const row of input.revenue??[]){
  if(!row||!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(row.month)||row.month>date.slice(0,7)||row.verified===false)continue;
  revenues.set(revenueMonth(row.month),row);
 }
 const newest=Math.max(...revenues.keys()),latestRevenue=revenues.get(newest);
 if(latestRevenue){
  const yearAgo=revenues.get(newest-12)?.revenue;
  const yoy=finite(latestRevenue.yoy)?latestRevenue.yoy:
   finite(latestRevenue.revenue)&&latestRevenue.revenue>=0&&finite(yearAgo)&&yearAgo>0?priceChange(latestRevenue.revenue,yearAgo):null;
  if(yoy!==null)add('revenue-yoy','fundamentals',yoy,yoy>0?'營收年增':'營收年減',signed(yoy,'%')+' · '+latestRevenue.month);
  const contiguous=Array.from({length:12},(_,i)=>revenues.get(newest-i)?.revenue);
  const rising=contiguous.slice(0,4);
  if(rising.every((value):value is number=>finite(value)&&value>=0))
   add('revenue-streak','fundamentals',rising.every((value,i)=>!i||value<rising[i-1])?1:0,'營收連續 3 個月月增',latestRevenue.month);
  if(contiguous.every((value):value is number=>finite(value)&&value>=0))
   add('revenue-high','fundamentals',contiguous.slice(1).every(value=>value<contiguous[0])?1:0,'創 12 個月營收新高',latestRevenue.month);
 }

 if(!input.historyVerified)return {conditions,coverage};
 const bars=input.bars.filter(row=>!row.provisional&&!row.stale&&row.hasTrade!==false&&row.date<=date&&validDate(row.date)&&validDailyBar(row)&&
  (!row.symbol||row.symbol===symbol)&&(!row.market||row.market===market)).sort((a,b)=>a.date.localeCompare(b.date));
 const last=bars.at(-1);
 if(!last||last.date!==date||new Set(bars.map(row=>row.date)).size!==bars.length)return {conditions,coverage};
 const window=(count:number)=>{
  const rows=bars.slice(-count),sessions=calendar.slice(-count);
  // The official calendar can cover fewer than 61 sessions. Check every
  // available date against the publication before using the earlier R2 bars.
  return rows.length===count&&sessions.length>=Math.min(count,60)&&sessions.every((d,i)=>d===rows[count-sessions.length+i].date)?rows:[];
 };
 const average=(rows:DailyBar[])=>rows.reduce((sum,row)=>sum+row.close,0)/rows.length;
 for(const period of [5,10,20,60]){
  const closes=window(period),previous=window(period+1).slice(0,-1);
  if(!closes.length)continue;
  const mean=average(closes),delta=last.close-mean;
  if(previous.length){
   const before=previous.at(-1)!.close-average(previous);
   const crossing=delta>EPSILON&&before<=EPSILON?1:delta< -EPSILON&&before>= -EPSILON?-1:0;
   add('ma'+period,'price',crossing,(crossing>0?'突破 ':'跌破 ')+period+' 日線','收盤 '+number.format(last.close)+' · MA'+period+' '+number.format(mean));
  }
  if(period===5||period===20){
   const bias=100*delta/mean;
   add('bias'+period,'price',Math.abs(bias)+EPSILON>=5?bias:0,period+' 日線'+(bias>0?'正乖離':'負乖離'),signed(bias,'%'));
  }
 }
 const week=window(6);
 if(week.length){
  const pct=priceChange(last.close,week[0].close);
  add('change5','price',Math.abs(pct)>15+EPSILON?pct:0,pct>0?'近 5 日漲幅超過 15%':'近 5 日跌幅超過 15%',signed(pct,'%'));
  const {ratio,count}=recentVolume(last,week.slice(0,-1));
  if(count===5&&ratio!==null)add('volume','price',ratio>=1.5?1:ratio<=.6?-1:0,ratio>=1.5?'量增':'量縮',
   number.format(ratio)+' 倍 · 前 5 日均量');
 }
 const two=window(2);
 const reference=finite(input.previousClose)&&input.previousClose>0?input.previousClose:two[0]?.close;
 if(reference){
  const gap=priceChange(last.open,reference);
  add('open-gap','price',Math.abs(gap)>3+EPSILON?gap:0,gap>0?'開盤高於昨收 3%':'開盤低於昨收 3%',signed(gap,'%'));
 }
 let streak=two.length===2&&Math.sign(two[0].close-two[0].open)===Math.sign(last.close-last.open)
  ?Math.sign(last.close-last.open):0;
 let interval='2 日',streakKnown=two.length===2;
 if(!streak){
  const byDate=new Map(bars.map(row=>[row.date,row]));
  const weeks=[...new Set(calendar.map(isoWeek))].slice(1,-1).slice(-2);
  const candles=weeks.map(week=>calendar.filter(d=>isoWeek(d)===week).map(day=>byDate.get(day)));
  if(candles.length===2&&candles.every(rows=>rows.every(row=>row!==undefined))){
   const signs=candles.map(rows=>Math.sign(rows.at(-1)!.close-rows[0]!.open));
   streak=signs[0]===signs[1]?signs[0]:0;
   interval='2 週';streakKnown=true;
  }
 }
 if(streakKnown)add('price-streak','price',streak,'連續 '+interval+(streak>0?'收紅':'收黑'),interval==='2 日'?'已收盤日 K':'兩根已結算週 K');
 return {conditions,coverage};
}
