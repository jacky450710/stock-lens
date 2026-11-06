import {verifiedMisReference} from './provider-reference';
import {verifiedOfficialChange} from './official-change-reference';
import {validDate,sourcePriority} from './data-integrity';
export const LIVE_VERSION='live-integrity-v1';
export const taipeiDate=(now=new Date())=>new Date(now.getTime()+8*3600000).toISOString().slice(0,10);
export function quotePollDelay(now=new Date()){const local=new Date(now.getTime()+8*3600000),minutes=local.getUTCHours()*60+local.getUTCMinutes();return ![0,6].includes(local.getUTCDay())&&minutes>=540&&minutes<=810?10000:30000;}
export function validateLiveQuote(input:any,previous:any=null,now=new Date()){
 const q={...input};if(!/^\d{4,6}$/.test(q.id)||!['上市','上櫃'].includes(q.market))throw Error('LIVE_IDENTITY_INVALID');
 const stamp=Date.parse(q.time),date=taipeiDate(new Date(stamp));if(!Number.isFinite(stamp)||stamp>now.getTime()+60000||!validDate(q.tradeDate)||q.tradeDate!==date||date>taipeiDate(now))throw Error('LIVE_DATE_INVALID');
 const indicative=q.provider==='mis-personal'&&q.market==='上櫃'&&q.quoteType==='indicative-reference'&&q.canonical===false&&q.hasTrade===false&&['bid','ask','previous-reference','provider-pz-reference'].includes(q.priceBasis);
 if(indicative){if(!Number.isFinite(q.price)||q.price<=0||!Number.isSafeInteger(q.volume)||q.volume<0)throw Error('LIVE_REFERENCE_INVALID');if(![q.open,q.high,q.low].every(v=>v===null)&&(![q.open,q.high,q.low].every(Number.isFinite)||q.low<=0||q.high<q.low||q.open<q.low||q.open>q.high))throw Error('LIVE_REFERENCE_OHLC_INVALID');}
 else if(![q.price,q.open,q.high,q.low,q.volume].every(Number.isFinite)||q.price<=0||q.open<=0||q.low<=0||q.high<Math.max(q.open,q.price)||q.low>Math.min(q.open,q.price)||q.volume<0)throw Error('LIVE_OHLCV_INVALID');
 const official=verifiedOfficialChange(q)||verifiedMisReference(q);
 if(!official&&q.previous!==null&&q.previous!==undefined&&(!Number.isFinite(q.previous)||q.previous<=0||!validDate(q.previousTradeDate)||q.previousTradeDate>=date))throw Error('LIVE_PREVIOUS_REFERENCE_INVALID');
 if(previous&&(stamp<Date.parse(previous.time)||q.id!==previous.id||q.market!==previous.market||stamp===Date.parse(previous.time)&&sourcePriority(q.source)<sourcePriority(previous.source)||date===previous.tradeDate&&q.volume<previous.volume))throw Error('LIVE_TRUSTED_DOWNGRADE');
 const prior=official?.reference??q.previous??null,change=official?.change??(prior===null?null:q.price-prior);return {...q,...(official||{}),previous:prior,previousTradeDate:official?null:q.previousTradeDate,change,changePct:official?.percent??(prior===null?null:change!/prior*100),changePercent:official?.percent??(prior===null?null:change!/prior*100),changeUnavailable:prior===null,integrityVersion:LIVE_VERSION};
}
export function provisionalSeries(raw:any[],quote:any,now=new Date()){
 if(!raw?.length||!quote||quote.hasTrade===false||quote.quoteType==='indicative-reference'||quote.canonical||quote.id!==String(raw.at(-1)?.symbol||quote.id)||quote.tradeDate!==taipeiDate(now)||quote.tradeDate<=raw.at(-1).date)return {bars:raw,provisional:false,baseDate:raw?.at(-1)?.date||null};
 try{const q=validateLiveQuote(quote,null,now);if(q.previousTradeDate!==raw.at(-1).date||q.previous!==raw.at(-1).close)return {bars:raw,provisional:false,baseDate:raw.at(-1).date};return {bars:[...raw,{date:q.tradeDate,open:q.open,high:q.high,low:q.low,close:q.price,volume:q.volume,provisional:true}],provisional:true,baseDate:raw.at(-1).date};}catch{return {bars:raw,provisional:false,baseDate:raw.at(-1)?.date||null};}
}
