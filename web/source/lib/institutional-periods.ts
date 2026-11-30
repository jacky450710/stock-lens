import {validDate} from './data-integrity';
import {institutionalNetRatio} from './institutional-net-ratio';
/** Calendar coverage and observed subtotals are separate. Never promote X<N sessions to N-day evidence. */
export const INSTITUTIONAL_WINDOWS=[1,3,5,10,20,30,60] as const;
export function institutionalPeriods(days:any[],calendarDates:string[],latest:string,calendarVerified:boolean){
 const identities=new Set(days.flatMap(d=>[d.id,d.symbol].filter(v=>v!=null).map(String)));if(identities.size>1)throw Error('INSTITUTIONAL_IDENTITY_CONFLICT');
 const markets=new Set(days.map(d=>d.market).filter(Boolean));if(markets.size>1)throw Error('INSTITUTIONAL_MARKET_CONFLICT');
 const map=new Map<string,any>();for(const d of days){if(!validDate(d.date)||d.date>latest||!['foreign','trust','dealer','total'].every(k=>Number.isSafeInteger(d[k]))||d.foreign+d.trust+d.dealer!==d.total)continue;const prior=map.get(d.date);if(prior&&['foreign','trust','dealer','total'].some(k=>prior[k]!==d[k]))throw Error('INSTITUTIONAL_DUPLICATE_DATE_CONFLICT');map.set(d.date,d);}
 const basisConsistent=new Set(days.map(d=>d.institutionalBasis||(markets.has('上市')?'TWSE-ForeignInvestor-ex-self':'official-default'))).size<=1;
 const validCalendar=basisConsistent&&calendarVerified&&validDate(latest)&&calendarDates.length>0&&new Set(calendarDates).size===calendarDates.length&&calendarDates.every((d,i)=>validDate(d)&&d<=latest&&(!i||d>calendarDates[i-1]))&&calendarDates.at(-1)===latest;
 const dates=[...new Set(calendarDates.length?calendarDates:[...map.keys()])].filter(d=>d<=latest).sort();
 return INSTITUTIONAL_WINDOWS.map(period=>{const expected=dates.slice(-period),used=expected.filter(d=>map.has(d)),availableDays=used.length,partialInvestors=['foreign','trust','dealer'].map((k,i)=>({label:['外資','投信','自營商'][i],net:availableDays?used.reduce((sum,date)=>sum+map.get(date)[k],0):null}));const partialTotal=availableDays?partialInvestors.reduce((sum,g)=>sum+g.net!,0):null,complete=validCalendar&&expected.length===period&&expected.at(-1)===latest&&availableDays===period;
  const model914=Object.fromEntries(['foreign','trust','dealer','total'].map(k=>[k,institutionalNetRatio(used.map(d=>map.get(d)[k]),complete)]));
  return {model914, dailyRows:used.map(date=>map.get(date)), missingDates:expected.filter(d=>!map.has(d)),period,dates:used,expectedDates:expected,startDate:used[0]||null,endDate:used.at(-1)||null,complete,calendarVerified:validCalendar,availableDays,expectedDays:period,status:complete?'ready':availableDays?'partial':'unavailable',investors:partialInvestors.map(g=>({...g,net:complete?g.net:null})),total:complete?partialTotal:null,partialInvestors,partialTotal};});
}
export function checkedCalendarComplete(checks:{date:string;status:string}[],start:string,end:string){if(!start||!end)return false;const map=new Map(checks.map(d=>[d.date,d.status]));for(let t=Date.parse(start+'T00:00:00Z'),last=Date.parse(end+'T00:00:00Z');t<=last;t+=86400000){const d=new Date(t);if([0,6].includes(d.getUTCDay()))continue;if(!['published','official-no-records'].includes(map.get(d.toISOString().slice(0,10))||''))return false;}return true;}
