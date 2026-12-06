import {isStockSymbol} from './catalog';
import {verifiedMisReference} from './provider-reference';
import {verifiedOfficialChange} from './official-change-reference';
import {validDate,sourcePriority,latestCompletedDate} from './data-integrity';
export const LIVE_VERSION='live-integrity-v1';
export const taipeiDate=(now=new Date())=>new Date(now.getTime()+8*3600000).toISOString().slice(0,10);
export function quotePollDelay(now=new Date()){const local=new Date(now.getTime()+8*3600000),minutes=local.getUTCHours()*60+local.getUTCMinutes();return ![0,6].includes(local.getUTCDay())&&minutes>=540&&minutes<=810?10000:30000;}
export function validateLiveQuote(input:any,previous:any=null,now=new Date()){
 const q={...input};if(!isStockSymbol(q.id)||!['上市','上櫃'].includes(q.market))throw Error('LIVE_IDENTITY_INVALID');
 const stamp=Date.parse(q.time),date=taipeiDate(new Date(stamp));if(!Number.isFinite(stamp)||stamp>now.getTime()+60000||!validDate(q.tradeDate)||q.tradeDate!==date||date>taipeiDate(now))throw Error('LIVE_DATE_INVALID');
 const indicative=q.provider==='mis-personal'&&q.market==='上櫃'&&q.quoteType==='indicative-reference'&&q.canonical===false&&q.hasTrade===false&&['bid','ask','previous-reference','provider-pz-reference'].includes(q.priceBasis);
 const published=q.canonical===true&&q.provider==='nas-r2'&&q.quoteType==='official-daily';
 if(published){
  if(!Number.isFinite(q.price)||q.price<=0||q.volume!=null&&(!Number.isSafeInteger(q.volume)||q.volume<0)||[q.open,q.high,q.low].some(v=>v!=null&&(!Number.isFinite(v)||v<=0))||q.high!=null&&q.high<Math.max(q.open??q.price,q.price)||q.low!=null&&q.low>Math.min(q.open??q.price,q.price))throw Error('LIVE_OHLCV_INVALID');
 }else if(indicative){if(!Number.isFinite(q.price)||q.price<=0||!Number.isSafeInteger(q.volume)||q.volume<0)throw Error('LIVE_REFERENCE_INVALID');if(![q.open,q.high,q.low].every(v=>v===null)&&(![q.open,q.high,q.low].every(Number.isFinite)||q.low<=0||q.high<q.low||q.open<q.low||q.open>q.high))throw Error('LIVE_REFERENCE_OHLC_INVALID');}
 else if(![q.price,q.open,q.high,q.low,q.volume].every(Number.isFinite)||q.price<=0||q.open<=0||q.low<=0||q.high<Math.max(q.open,q.price)||q.low>Math.min(q.open,q.price)||q.volume<0)throw Error('LIVE_OHLCV_INVALID');
 const official=verifiedOfficialChange(q)||verifiedMisReference(q);
 if(!official&&q.previous!==null&&q.previous!==undefined&&(!Number.isFinite(q.previous)||q.previous<=0||!validDate(q.previousTradeDate)||q.previousTradeDate>=date))throw Error('LIVE_PREVIOUS_REFERENCE_INVALID');
 if(previous&&(stamp<Date.parse(previous.time)||q.id!==previous.id||q.market!==previous.market||stamp===Date.parse(previous.time)&&sourcePriority(q.source)<sourcePriority(previous.source)||date===previous.tradeDate&&q.volume<previous.volume))throw Error('LIVE_TRUSTED_DOWNGRADE');
 if(published&&!official&&q.previous==null){
  const change=Number.isFinite(q.change)?q.change:null,percent=Number.isFinite(q.changePercent)?q.changePercent:null;
  const valid=change==null||percent==null||Math.sign(change)===Math.sign(percent)||Math.abs(percent)<.005;
  return {...q,change:valid?change:null,changePct:valid?percent:null,changePercent:valid?percent:null,changeUnavailable:!valid||change===null&&percent===null,integrityVersion:LIVE_VERSION};
 }
 const prior=official?.reference??q.previous??null,change=official?.change??(prior===null?null:q.price-prior);return {...q,...(official||{}),previous:prior,previousTradeDate:official?null:q.previousTradeDate,change,changePct:official?.percent??(prior===null?null:change!/prior*100),changePercent:official?.percent??(prior===null?null:change!/prior*100),changeUnavailable:prior===null,integrityVersion:LIVE_VERSION};
}
export function provisionalSeries(raw:any[],quote:any,now=new Date()){
 if(!raw?.length||!quote||quote.hasTrade===false||quote.quoteType==='indicative-reference'||quote.canonical||quote.id!==String(raw.at(-1)?.symbol||quote.id)||quote.tradeDate!==taipeiDate(now)||quote.tradeDate<=raw.at(-1).date)return {bars:raw,provisional:false,baseDate:raw?.at(-1)?.date||null};
 try{const q=validateLiveQuote(quote,null,now);if(q.previousTradeDate!==raw.at(-1).date||q.previous!==raw.at(-1).close)return {bars:raw,provisional:false,baseDate:raw.at(-1).date};return {bars:[...raw,{date:q.tradeDate,open:q.open,high:q.high,low:q.low,close:q.price,volume:q.volume,provisional:true}],provisional:true,baseDate:raw.at(-1).date};}catch{return {bars:raw,provisional:false,baseDate:raw.at(-1)?.date||null};}
}

/** A quote admitted from the same R2 publication in both the reader and UI. */
export function nasStockQuote(row:any,fetchedAt?:string|null){
 if(!row||!['TWSE','TPEx'].includes(row.market)||!validDate(row.date)||row.date>latestCompletedDate())return null;
 const dated=validDate(row.previousTradeDate)&&row.previousTradeDate<row.date;
 try{return validateLiveQuote({
  id:String(row.symbol),name:row.name,market:row.market==='TPEx'?'上櫃':'上市',
  price:row.close,open:row.open??null,high:row.high??null,low:row.low??null,volume:row.shares??(row.volumeUnit==='shares'?row.volume:null)??null,
  tradeDate:row.date,time:row.date+'T13:30:00+08:00',fetchedAt,source:'NAS R2 / '+row.market,
  provider:'nas-r2',quoteType:'official-daily',canonical:true,
  previous:dated?row.previousClose??row.previous??null:null,previousTradeDate:dated?row.previousTradeDate:null,
  change:row.change,changePercent:row.pct,changeComparisonOnly:row.changeComparisonOnly===true,
 });}catch{return null;}
}
