/** Verified, same-basis adjacent daily price gaps. No interpolation or corporate-action inference. */
export type PriceGap={id:string;date:string;previousDate:string;direction:'up'|'down';originalLower:number;originalUpper:number;lower:number;upper:number;status:'open'|'partial'|'filled';filledAt:string|null;position:'support'|'resistance'|'inside';verified:boolean;reason:string|null};
export function dailyGaps(bars:any[],options:{mode?:'raw'|'adjusted';calendar?:string[];actions?:any[];adjustmentVerified?:boolean;revision?:string;price?:number}={}){
 const mode=options.mode||'raw',calendar=options.calendar||[],actions=options.actions||[],price=options.price??bars.at(-1)?.close,rows=bars.filter(b=>!b.provisional&&!b.date.includes('T'));
 if(rows.some((b,i)=>!/^\d{4}-\d{2}-\d{2}$/.test(b.date)||![b.open,b.high,b.low,b.close].every(n=>Number.isFinite(n)&&n>0)||b.high<Math.max(b.open,b.close)||b.low>Math.min(b.open,b.close)||i>0&&b.date<=rows[i-1].date))return {gaps:[] as PriceGap[],unverified:[] as PriceGap[],reason:'GAP_DAILY_SERIES_INVALID',basis:mode};
 const gaps:PriceGap[]=[],unverified:PriceGap[]=[];
 for(let i=1;i<rows.length;i++){
  const a=rows[i-1],b=rows[i],up=b.low>a.high,down=b.high<a.low;if(!up&&!down)continue;
  const index=calendar.indexOf(b.date),adjacent=index>0&&calendar[index-1]===a.date;
  const action=actions.some(e=>e.date===b.date),sameRawReference=b.previousTradeDate===a.date&&Number.isFinite(b.previousClose)&&Math.abs(b.previousClose-a.close)<1e-6&&!!b.previousSource;
  const sameAdjusted=options.adjustmentVerified===true&&!!options.revision&&[a,b].every(r=>Number.isFinite(r.adjustmentFactor)&&r.adjustmentFactor>0&&r.corporateActionRevision===options.revision);
  const actionAfter=actions.some(e=>e.date>b.date&&e.date<=rows.at(-1).date),referenceChain=rows.slice(i).every((r,j)=>r.previousTradeDate===rows[i+j-1].date&&!!r.previousSource&&Number.isFinite(r.previousClose)&&Math.abs(r.previousClose-rows[i+j-1].close)<1e-6);
  const verified=adjacent&&(mode==='adjusted'?sameAdjusted:!action&&!actionAfter&&sameRawReference&&referenceChain),reason=!adjacent?'GAP_ADJACENT_SESSION_UNVERIFIED':mode==='raw'&&(action||actionAfter)?'GAP_CORPORATE_ACTION':!verified?'GAP_PRICE_BASIS_UNVERIFIED':null;
  const g:PriceGap={id:a.date+':'+b.date+':'+mode,date:b.date,previousDate:a.date,direction:up?'up':'down',originalLower:up?a.high:b.high,originalUpper:up?b.low:a.low,lower:up?a.high:b.high,upper:up?b.low:a.low,status:'open',filledAt:null,position:'inside',verified,reason};
  for(const next of rows.slice(i+1)){if(up&&next.low<g.upper){g.upper=Math.max(g.lower,next.low);g.status=g.upper===g.lower?'filled':'partial';}if(down&&next.high>g.lower){g.lower=Math.min(g.upper,next.high);g.status=g.upper===g.lower?'filled':'partial';}if(g.status==='filled'){g.filledAt=next.date;break;}}
  g.position=price>g.upper?'support':price<g.lower?'resistance':'inside';(verified?gaps:unverified).push(g);
 }
 return {gaps,unverified,reason:null,basis:mode};
}
