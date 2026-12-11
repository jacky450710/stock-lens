import {FUND_SECTORS} from './fund-sector-registry';
import type {ChipsReport} from './index-tape';
import {distinctSectorLeaders,marketBreadth,type TodaySnapshot} from './today-dashboard-model';
import type {IndexReading} from './today-market-summary';

export type YouTubeMarketQuotes={snapshot?:TodaySnapshot|null;index?:IndexReading|null};
export type YouTubeMarketChips={report?:(ChipsReport&{generatedAt?:string})|null};
const markets=['TWSE','TPEx'] as const;
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const positive=(n:unknown):n is number=>finite(n)&&n>0;

export function youtubeMarketBrief(date:string,quotes:YouTubeMarketQuotes|null,chips:YouTubeMarketChips|null){
 const indices=markets.map(market=>{
  const report=chips?.report;
  const cash=report?.indices?.[market];
  if(cash?.date===date&&positive(cash.close)){
   const previous=positive(cash.previousClose)?cash.previousClose:finite(cash.change)?cash.close-cash.change:null;
   const points=positive(previous)?cash.close-previous:null;
   return {market,close:cash.close,points,pct:points!==null&&positive(previous)?points/previous*100:null,
    generatedAt:report?.generatedAt};
  }
  const index=market==='TWSE'?quotes?.index:null;
  return index?.date===date&&positive(index.close)?
   {market,close:index.close,points:finite(index.changePoints)?index.changePoints:null,
    pct:finite(index.changePercent)?index.changePercent:null,generatedAt:quotes?.snapshot?.generatedAt}:
   {market,close:null,points:null,pct:null,generatedAt:undefined};
 });

 const rows=quotes?.snapshot?.quotes;
 const comparable=Array.isArray(rows)?rows.filter(q=>q?.date===date&&/^[1-9]\d{3}$/.test(q.symbol)&&
  positive(q.close)&&finite(q.pct)&&q.shares!==0&&!q.changeComparisonOnly):[];
 const bySymbol=new Map(comparable.map(row=>[row.symbol,row]));
 const sectors=FUND_SECTORS.flatMap(({name,ids})=>{
  const members=[...new Set(ids)].flatMap(id=>{const row=bySymbol.get(id);return row?[row]:[];});
  const breadth=marketBreadth(members);
  return breadth.known>=2&&positive(breadth.average)?
   [{name,members,pct:breadth.average}]:[];
 }).sort((a,b)=>b.pct-a.pct);
 return {indices,leaders:distinctSectorLeaders(sectors),breadth:marketBreadth([...bySymbol.values()]),
  sectorTime:comparable.length?quotes?.snapshot?.generatedAt:undefined};
}
