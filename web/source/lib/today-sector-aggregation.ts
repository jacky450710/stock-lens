import {fundSectorDefinitions} from './fund-sector-model';
import type {TodaySector,TodaySnapshot,TodayStock} from './today-dashboard-model';
/** Existing research baskets and classified sectors; membership never borrowed to fill gaps. */
const definitions=fundSectorDefinitions([]).map(d=>({name:d.name,ids:[...new Set(d.ids)]}));
export function aggregateDashboardSectors(snapshot:TodaySnapshot,stocks:TodayStock[]):TodaySector[]{
 const quotes=new Map(snapshot.quotes.map(q=>[q.symbol,q])),facts=new Map(stocks.map(s=>[s.market+':'+s.symbol,new Map(s.days.map(d=>[d.date,d]))]));
 const dates=snapshot.calendar.slice(-25),output:TodaySector[]=[],names=new Set<string>();
 for(const definition of definitions){
  const members=definition.ids.flatMap(symbol=>{const q=quotes.get(symbol);return q?[{symbol,market:q.market}]:[];});
  if(!members.length)continue;
  const daily=dates.map(date=>{let covered=0,amount=0;for(const member of members){const quote=quotes.get(member.symbol),day=facts.get(member.market+':'+member.symbol)?.get(date);if(day&&quote?.close){covered++;amount+=day.total*quote.close;}}return {date,amount:covered?amount:null,covered,total:definition.ids.length,complete:covered===definition.ids.length};});

  const published=snapshot.sectors.find(s=>s.name===definition.name&&s.members.length===members.length&&s.members.every(m=>members.some(k=>m.symbol===k.symbol&&m.market===k.market)));
  const merged=daily.map(d=>{const p=published?.daily.find(p=>p.date===d.date);return p&&p.amount!==null&&p.covered>d.covered?p:d;});
  const recent=merged.slice(-5),previous=merged.slice(-6,-1),sum=(days:typeof daily)=>days.some(d=>d.amount!==null)?days.reduce((n,d)=>n+(d.amount??0),0):null,netAmount=sum(recent),prior=sum(previous);
  output.push({name:definition.name,members,daily:merged,netAmount,acceleration:netAmount!==null&&prior!==null?netAmount-prior:null});names.add(definition.name);
 }
 // Preserve NAS-only baskets; these are real published records, not synthetic placeholders.
 for(const sector of snapshot.sectors)if(!names.has(sector.name))output.push(sector);
 return output;
}
