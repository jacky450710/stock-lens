import {quoteTick} from './price-format';
export type StockLimitState='up'|'down'|null;
export type StockLimitQuote={symbol?:unknown;id?:unknown;close?:unknown;price?:unknown;previousClose?:unknown;previous?:unknown;changePercent?:unknown;changePct?:unknown;pct?:unknown;high?:unknown;low?:unknown;hasTrade?:unknown;noDailyLimit?:unknown;changeUnavailable?:unknown;validation?:{valid?:boolean;publicationFailed?:boolean}};
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
/** Ordinary Taiwan shares only. ETF, no-limit/new-listing metadata and indicative bids are excluded. */
export function stockPriceLimit(q:StockLimitQuote|null|undefined):StockLimitState{
 if(!q||!/^\d{4}$/.test(String(q.symbol??q.id??''))||String(q.symbol??q.id).startsWith('0')||q.noDailyLimit===true||q.hasTrade===false||q.changeUnavailable===true||q.validation?.valid===false||q.validation?.publicationFailed)return null;
 const price=q.close??q.price,previous=q.previousClose??q.previous,provided=q.changePercent??q.changePct??q.pct,pct=positive(price)&&positive(previous)?(price/previous-1)*100:typeof provided==='number'&&Number.isFinite(provided)?provided:null;
 if(pct===null||pct===0||Math.abs(pct)>10.1)return null;
 const direction=pct>0?'up':'down';
 if(positive(price)){
  const step=quoteTick(price,String(q.symbol??q.id)),tolerance=step*.1;
  if(positive(previous)){const raw=previous*(direction==='up'?1.1:.9),tick=quoteTick(raw,String(q.symbol??q.id)),limit=(direction==='up'?Math.floor(raw/tick+1e-8):Math.ceil(raw/tick-1e-8))*tick;if(Math.abs(price-limit)>tolerance)return null;return direction;}
  else if(direction==='up'&&positive(q.high)&&q.high-price>tolerance||direction==='down'&&positive(q.low)&&price-q.low>tolerance)return null;
 }
 return Math.abs(pct)>=9.5?direction:null;
}
export const priceLimitLabel=(state:StockLimitState)=>state==='up'?'漲停':state==='down'?'跌停':'';
export const priceLimitClass=(state:StockLimitState)=>state?'stock-limit stock-limit-'+state:'';
