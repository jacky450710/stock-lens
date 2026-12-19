import {mergePresent,technicalScreenMetrics,type ScreenMetric} from './smart-stock-screen';
import type {TodaySnapshot,TodayStock} from './today-dashboard-model';
export type ScreenBar={symbol:string;market:'TWSE'|'TPEx';date:string;close:number;open:number|null;high:number|null;low:number|null;volume:number|null};
export type MarketDay={market:'TWSE'|'TPEx';date:string;stocks:ScreenBar[];source:string};
export const SCREEN_REVISION='canonical-history-r2-daily-9';
/** Only whole-market dated observations. No institutional shares are interpreted as volume or price. */
export function mergeScreenDays(old:MarketDay[],incoming:MarketDay[]){const all=new Map(old.map(d=>[d.market+':'+d.date,d]));for(const day of incoming){
 const key=day.market+':'+day.date,stocks=new Map(all.get(key)?.stocks.map(b=>[b.symbol,b]));
 for(const bar of day.stocks)stocks.set(bar.symbol,mergePresent(stocks.get(bar.symbol),bar));
 if(stocks.size)all.set(key,{...day,stocks:[...stocks.values()]});
}const dates=[...new Set([...all.values()].map(d=>d.date))].sort().slice(-60);return [...all.values()].filter(d=>dates.includes(d.date));}
export function metricsFromMarketDays(days:MarketDay[]){const stocks=new Map<string,ScreenBar[]>();for(const d of days)for(const b of d.stocks){const k=b.market+':'+b.symbol;if(!stocks.has(k))stocks.set(k,[]);stocks.get(k)!.push(b);}return Object.fromEntries([...stocks].map(([k,b])=>[k,technicalScreenMetrics(b[0].symbol,b[0].market,b,undefined)]));}
export function activeScreenPool(snapshot:TodaySnapshot|null,stocks:TodayStock[],cached:Record<string,ScreenMetric>,count=150){const quotes=new Map(snapshot?.quotes.map(q=>[q.market+':'+q.symbol,q])||[]),keys=stocks.map(s=>s.market+':'+s.symbol),flows=new Map(stocks.map(s=>{const key=s.market+':'+s.symbol;return [key,Math.abs((s.days.at(-1)?.total||0)*(quotes.get(key)?.close||0))];})),byValue=[...keys].sort((a,b)=>(quotes.get(b)?.turnover||0)-(quotes.get(a)?.turnover||0)),byFlow=[...keys].sort((a,b)=>(flows.get(b)||0)-(flows.get(a)||0)),chosen=new Set<string>();for(let i=0;i<keys.length&&chosen.size<Math.min(count,keys.length);i++){if(byValue[i])chosen.add(byValue[i]);if(chosen.size<count&&byFlow[i])chosen.add(byFlow[i]);}for(const key of keys)if(cached[key]?.ma5!=null)chosen.add(key);return chosen;}
export type ScreenRevenue={symbol:string;market:'TWSE'|'TPEx';month:string;revenue:number};
export function revenueScreenMetrics(metrics:Record<string,ScreenMetric>,rows:ScreenRevenue[]){
 if(!rows.length)return metrics;
 const result={...metrics},byStock=new Map<string,Map<string,number>>();
 for(const r of rows){
  if(!Number.isFinite(r.revenue)||r.revenue<0)continue;
  const k=r.market+':'+r.symbol;
  if(!byStock.has(k))byStock.set(k,new Map());
  byStock.get(k)!.set(r.month,r.revenue);
 }
 for(const [key,all] of byStock){
  const m=metrics[key];
  if(!m?.revenueMonth)continue;
  if(m.revenue!=null)all.set(m.revenueMonth,m.revenue);
  const [year,month]=m.revenueMonth.split('-').map(Number);
  if(!year||!month)continue;
  const v=Array.from({length:13},(_,i)=>all.get(new Date(Date.UTC(year,month-1-i,1)).toISOString().slice(0,7)));
  if(v[0]===undefined)continue;
  const annual=v[12];
  result[key]={...m,revenue:v[0],
   ...(m.yoy==null&&annual!=null&&annual>0?{yoy:(v[0]-annual)*100/annual}:{}),
   ...(m.revenueGrowing==null&&v[1]!=null&&v[2]!=null?{revenueGrowing:v[0]>v[1]&&v[1]>v[2]}:{}),
   ...(m.revenueHigh12==null&&v.slice(0,12).every(n=>n!==undefined)?{revenueHigh12:v[0]>Math.max(...v.slice(1,12) as number[])}:{})};
 }
 return result;
}
