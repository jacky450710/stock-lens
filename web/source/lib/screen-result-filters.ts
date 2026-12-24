import {stockPriceLimit} from './stock-price-limit';
import type {TodayQuote,TodaySnapshot} from './today-dashboard-model';

export const lotThresholds=[0,300,500,1000] as const;
export type LotThreshold=typeof lotThresholds[number];
export type ResultFilters={minimumLots:LotThreshold;excludeLimitUp:boolean;industry:string|null};
type FilterAction={type:'volume';value:LotThreshold}|{type:'limit'}|{type:'industry';value:string|null}|{type:'reset'};
export const defaultResultFilters:ResultFilters={minimumLots:0,excludeLimitUp:false,industry:null};

export function updateResultFilters(state:ResultFilters,action:FilterAction):ResultFilters{
 switch(action.type){
  case 'volume':return {...state,minimumLots:action.value};
  case 'limit':return {...state,excludeLimitUp:!state.excludeLimitUp};
  case 'industry':return {...state,industry:state.industry===action.value?null:action.value};
  case 'reset':return defaultResultFilters;
 }
}

type StockKey=Pick<TodayQuote,'symbol'|'market'>;
export const resultStockKey=({market,symbol}:StockKey)=>market+':'+symbol;

export function latestResultQuotes(snapshot:TodaySnapshot|null){
 const quotes=snapshot?.quotes??[];
 const date=snapshot?.quoteDate||quotes.reduce((latest,q)=>q.date>latest?q.date:latest,'');
 return new Map(quotes.filter(q=>q.date===date).map(q=>[resultStockKey(q),q]));
}

export function passesResultQuoteFilters(quote:TodayQuote|undefined,{minimumLots,excludeLimitUp}:ResultFilters){
 const shares=quote?.shares;
 if(minimumLots>0&&(typeof shares!=='number'||!Number.isFinite(shares)||shares/1000<minimumLots))return false;
 if(!excludeLimitUp||!quote||quote.changeComparisonOnly||typeof quote.close!=='number'||!Number.isFinite(quote.close)||quote.close<=0)return true;
 const previousClose=quote.previousClose??(typeof quote.change==='number'?quote.close-quote.change:null);
 return stockPriceLimit({...quote,previousClose,hasTrade:typeof shares==='number'?shares>0:undefined})!=='up';
}

export function screenResultIndustry(stock:StockKey,industries:Record<string,string>){
 return industries[resultStockKey(stock)]||'未分類';
}

export function groupScreenResults<T>(rows:readonly T[],selectedIndustry:string|null,industryFor:(row:T)=>string){
 const counts=new Map<string,number>();
 for(const row of rows){
  const name=industryFor(row);
  counts.set(name,(counts.get(name)??0)+1);
 }
 const groups=[...counts].sort(([a,n],[b,m])=>m-n||a.localeCompare(b,'zh-Hant'));
 const industry=selectedIndustry&&counts.has(selectedIndustry)?selectedIndustry:null;
 return {groups,industry,rows:industry?rows.filter(row=>industryFor(row)===industry):rows};
}
