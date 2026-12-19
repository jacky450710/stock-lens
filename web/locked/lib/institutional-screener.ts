import {institutionalPeriods} from './institutional-periods';
import type {TodaySnapshot,TodayStock,StockFlowDay,MarketName} from './today-dashboard-model';
export type FlowScope='foreign'|'trust'|'together'|'streak';
export type FlowView='institution'|'quiet'|'contrarian'|'anomaly'|'cross';
export type FlowOptions={view:FlowView;scope:FlowScope;side:'buy'|'sell';period:1|5|10;unit:'amount'|'lots';market:'all'|MarketName;query:string;cross:'same'|'opposite';streakInstitution:'foreign'|'trust'};
export type ScreenStock={symbol:string;name:string;market:MarketName;date:string;priceDate:string;price:number|null;pct:number|null;foreign:number;trust:number;total:number;foreignStreak:number;trustStreak:number;foreignStreakShares:number;trustStreakShares:number;streakCapped:boolean;available:number;value:number;amount:number|null;lots:number};
export function observedStreak(days:StockFlowDay[],key:'foreign'|'trust',calendar:string[]){
 const last=days.at(-1);if(!last||last[key]===0||calendar.length&&last.date!==calendar.at(-1))return {days:0,shares:0};const sign=Math.sign(last[key]),dates=calendar.filter(d=>d<=last.date);let n=0,shares=0;
 for(let i=days.length-1;i>=0;i--){const day=days[i];if(Math.sign(day[key])!==sign)break;if(n&&dates[dates.length-1-n]!==day.date)break;n++;shares+=day[key];}return {days:n*sign,shares};
}
export function screenFacts(snapshot:TodaySnapshot|null,stocks:TodayStock[],period:1|5|10=1):ScreenStock[]{
 const quotes=new Map(snapshot?.quotes.map(q=>[q.market+':'+q.symbol,q])||[]),calendar=[...new Set(snapshot?.calendar||[])].sort();
 return stocks.flatMap(s=>{const days=[...new Map(s.days.map(d=>[d.date,d])).values()].sort((a,b)=>a.date.localeCompare(b.date)),last=days.at(-1);if(!last||!/^\d{4}$/.test(s.symbol)||s.symbol.startsWith('0'))return [];if(snapshot?.generationId&&s.sourceGeneration&&s.sourceGeneration!==snapshot.generationId)return [];
 const sessions=snapshot?.calendarByMarket?.[s.market]??calendar;
 const window=institutionalPeriods(days,sessions,last.date,!!sessions.length).find(p=>p.period===period)!;
 if(!window.availableDays)return [];
 const q=quotes.get(s.market+':'+s.symbol)||s.quote,price=q?.close??null;
 const foreign=window.partialInvestors[0].net!,trust=window.partialInvestors[1].net!,total=window.partialTotal!;
 const fs=observedStreak(days,'foreign',sessions),ts=observedStreak(days,'trust',sessions);return [{symbol:s.symbol,name:quotes.get(s.market+':'+s.symbol)?.name||s.name||s.symbol,market:s.market,date:last.date,priceDate:q?.date||'',price,pct:q?.pct??null,foreign,trust,total,foreignStreak:fs.days,trustStreak:ts.days,foreignStreakShares:fs.shares,trustStreakShares:ts.shares,streakCapped:Math.abs(fs.days)===days.length||Math.abs(ts.days)===days.length,available:window.availableDays,value:0,amount:price===null?null:total*price,lots:total/1000}];});
}
export function selectFlowStocks(facts:ScreenStock[],o:FlowOptions){
 const side=o.side==='buy'?1:-1;return facts.flatMap(r=>{if(o.market!=='all'&&r.market!==o.market||o.query&&!`${r.symbol} ${r.name}`.toLowerCase().includes(o.query.toLowerCase().trim()))return [];
 let shares=o.scope==='foreign'?r.foreign:o.scope==='trust'?r.trust:r.foreign+r.trust;
 if(o.view==='quiet'||o.view==='contrarian'){shares=r.total;if(r.pct===null||o.view==='quiet'&&Math.abs(r.pct)>2||o.view==='contrarian'&&r.pct>=0||shares<=0)return [];}
 else if(o.view==='cross'){shares=r.foreign+r.trust;if(o.cross==='same'?r.foreign*side<=0||r.trust*side<=0:r.foreign*r.trust>=0)return [];if(o.cross==='same'&&shares*side<=0)return [];}
 else {if(o.scope==='together'&&(r.foreign*side<=0||r.trust*side<=0))return [];if(o.scope==='streak'){const streak=o.streakInstitution==='foreign'?r.foreignStreak:r.trustStreak;if(streak*side<3)return [];shares=o.streakInstitution==='foreign'?r.foreign:r.trust;}if(shares*side<=0)return [];}
 const amount=r.price===null?null:shares*r.price,lots=shares/1000,value=o.unit==='amount'?amount:lots;if(value===null)return [];return [{...r,amount,lots,value}];
 }).sort((a,b)=>{const opposed=o.view==='cross'&&o.cross==='opposite';return opposed?Math.abs(b.value)-Math.abs(a.value):side*(b.value-a.value);});
}
export function institutionalSignals(facts:ScreenStock[],date:string){
 const latest=facts.filter(r=>r.date===date),amount=(n:number,p:number|null)=>p===null?0:Math.abs(n*p);
 return [
 {id:'together',title:'外資、投信同一天都買超',rows:latest.filter(r=>r.foreign>0&&r.trust>0).sort((a,b)=>amount(b.foreign+b.trust,b.price)-amount(a.foreign+a.trust,a.price))},
 {id:'foreign',title:'外資連買 3 天以上',rows:latest.filter(r=>r.foreignStreak>=3).sort((a,b)=>b.foreignStreak-a.foreignStreak||amount(b.foreignStreakShares,b.price)-amount(a.foreignStreakShares,a.price))},
 {id:'trust',title:'投信連買 3 天以上',rows:latest.filter(r=>r.trustStreak>=3).sort((a,b)=>b.trustStreak-a.trustStreak||amount(b.trustStreakShares,b.price)-amount(a.trustStreakShares,a.price))}
 ];
}
