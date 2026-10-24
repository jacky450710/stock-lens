/** Adjacent-session formation, price basis and subsequent fill are separate proofs. */
export type PriceGap={id:string;date:string;previousDate:string;direction:'up'|'down';originalLower:number;originalUpper:number;lower:number;upper:number;status:'open'|'partial'|'filled';filledAt:string|null;position:'support'|'resistance'|'inside';verified:boolean;formationVerified:boolean;trackingVerified:boolean;trackingThrough:string;reason:string|null};
type Options={mode?:'raw'|'adjusted';calendar?:string[];actions?:any[];adjustmentVerified?:boolean;revision?:string;price?:number};
const matches=(a:number,b:number)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-6;
const adjusted=(b:any,o:Options)=>o.adjustmentVerified===true&&!!o.revision&&Number.isFinite(b.adjustmentFactor)&&b.adjustmentFactor>0&&b.corporateActionRevision===o.revision;
const rawReference=(a:any,b:any)=>b.previousTradeDate===a.date&&!!b.previousSource&&matches(b.previousClose,a.close);
// A validated official monthly OHLC/change observation can prove continuity
// independently of optional presentation previousClose/previousSource fields.
function rawContinuity(a:any,b:any){
 const monthly=['TWSE 官方月成交行情','TPEx 官方月成交行情'].includes(b.source);
 if(monthly&&Number.isFinite(b.providerChange))return matches(b.close-a.close,b.providerChange);
 const basis=b.gapPriceBasis;
 if(basis?.verified===true&&basis.mode==='raw'&&basis.date===b.date&&basis.source&&basis.corporateAction==='clear')return true;
 return rawReference(a,b);
}
export function dailyGaps(bars:any[],options:Options={}){
 const mode=options.mode||'raw',calendar=options.calendar||[],actions=options.actions||[],rows=bars.filter(b=>!b.provisional&&typeof b.date==='string'&&!b.date.includes('T')),price=options.price??rows.at(-1)?.close;
 const result={gaps:[] as PriceGap[],unverified:[] as PriceGap[],reason:null as string|null,basis:mode};
 if(rows.some((b,i)=>!/^\d{4}-\d{2}-\d{2}$/.test(b.date)||![b.open,b.high,b.low,b.close].every(n=>Number.isFinite(n)&&n>0)||b.high<Math.max(b.open,b.close)||b.low>Math.min(b.open,b.close)||i>0&&b.date<=rows[i-1].date))return {...result,reason:'GAP_DAILY_SERIES_INVALID'};
 const sessions=new Map(calendar.map((d,i)=>[d,i])),adjacent=(a:any,b:any)=>{const i=sessions.get(b.date);return i!==undefined&&i>0&&calendar[i-1]===a.date;},action=(date:string)=>actions.some(e=>e.date===date);
 for(let i=1;i<rows.length;i++){
  const a=rows[i-1],b=rows[i],up=b.low>a.high,down=b.high<a.low;if(!up&&!down)continue;
  // Formation needs only the actual adjacent pair, not every future reference.
  const formed=adjacent(a,b)&&(mode==='adjusted'?adjusted(a,options)&&adjusted(b,options):!action(b.date)&&rawReference(a,b)&&rawContinuity(a,b));
  const reason=!adjacent(a,b)?'GAP_ADJACENT_SESSION_UNVERIFIED':mode==='raw'&&action(b.date)?'GAP_CORPORATE_ACTION':!formed?'GAP_PRICE_BASIS_UNVERIFIED':null;
  const g:PriceGap={id:a.date+':'+b.date+':'+mode,date:b.date,previousDate:a.date,direction:up?'up':'down',originalLower:up?a.high:b.high,originalUpper:up?b.low:a.low,lower:up?a.high:b.high,upper:up?b.low:a.low,status:'open',filledAt:null,position:'inside',verified:formed,formationVerified:formed,trackingVerified:formed,trackingThrough:b.date,reason};
  // Fill tracking stops at an unknown session/basis/action. Never infer a fill
  // across a split, missing session or incompatible adjusted-price revision.
  if(formed)for(let j=i+1;j<rows.length;j++){
   const next=rows[j],prev=rows[j-1],sameBasis=mode==='adjusted'?adjusted(next,options):!action(next.date)&&rawContinuity(prev,next);
   if(!adjacent(prev,next)||!sameBasis){g.verified=false;g.trackingVerified=false;g.reason=!adjacent(prev,next)?'GAP_TRACKING_SESSION_MISSING':mode==='raw'&&action(next.date)?'GAP_TRACKING_CORPORATE_ACTION':'GAP_TRACKING_BASIS_UNVERIFIED';break;}
   g.trackingThrough=next.date;
   if(up&&next.low<g.upper){g.upper=Math.max(g.lower,next.low);g.status=g.upper===g.lower?'filled':'partial';}
   if(down&&next.high>g.lower){g.lower=Math.min(g.upper,next.high);g.status=g.upper===g.lower?'filled':'partial';}
   if(g.status==='filled'){g.filledAt=next.date;break;}
  }
  g.position=price>g.upper?'support':price<g.lower?'resistance':'inside';(g.verified?result.gaps:result.unverified).push(g);
 }
 return result;
}
/** SVG coordinates in the candle viewport, clipped to the price pane, not volume. */
export function gapRectangle(g:PriceGap,visible:any[],left:number,right:number,y:(n:number)=>number,top=20,bottom=178){
 if(!g.verified||g.status==='filled'||!visible.length||g.date>visible.at(-1).date)return null;
 const start=visible.findIndex(b=>b.date>=g.date);if(start<0)return null;
 const x=left+(right-left)*start/visible.length,upper=Math.max(top,y(g.upper)),lower=Math.min(bottom,y(g.lower));
 if(!Number.isFinite(upper)||!Number.isFinite(lower)||lower<=upper)return null;
 return {x,y:upper,width:right-x,height:Math.max(1,lower-upper)};
}
