export const QUADRANTS=[{id:'加速流入',label:'漲潮',hint:'加速流入'},{id:'流入放緩',label:'輪動',hint:'流入但放緩'},{id:'流出放緩',label:'觀望',hint:'流出但放緩'},{id:'加速流出',label:'退潮',hint:'加速流出'}] as const;
type Bubble={name:string;quadrant:string;netAmount:number;x:number;y:number;size:number;acceleration?:number};
type Positioned={name:string;quadrant:string;px:number;py:number;diameter:number};
export const BUBBLE_GAP=9;
const clamp=(n:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,n));
export function bubbleAmount(netAmount: number, partial: boolean) {
  const absolute = Math.abs(netAmount);
  // Avoid turning a small net flow into a signed zero.
  const value = absolute > 0 && absolute < .05
    ? (absolute * 10000).toLocaleString('zh-TW', {maximumFractionDigits: 4, useGrouping: false}) + '萬'
    : absolute.toFixed(1) + '億';
  return (partial ? '≈' : '') + (netAmount < 0 ? '−' : '+') + value;
}

/** A 100-unit circle keeps the same text and badge clearances at every replay scale.
 * Each row is capped at the chord along its outer edge, including glyph descenders. */
export function bubbleText(label: string, amount: string) {
  const names = label.split('\n');
  const stacked = names.length > 1;
  function row(text: string, y: number, size: number, limit: number) {
    const units = Array.from(text).reduce((sum, c) => {
      const em = /[0-9]/.test(c) ? .62 : c === '.' ? .3 : /[A-Za-z+−≈]/.test(c) ? .74 : 1;
      return sum + em;
    }, 0);
    return {text, y, size, width: Math.min(limit, units * size)};
  }
  return [
    ...names.map((text, i) => stacked ? row(text, 40 + i * 19, 19, i === 0 ? 70 : 80) : row(text, 49, 22, 80)),
    stacked ? row(amount, 77, 17, 68) : row(amount, 71, 19, 76),
  ];
}

export function bubbleP90(values:number[]){const sorted=values.filter(Number.isFinite).map(Math.abs).sort((a,b)=>a-b);return Math.max(.01,sorted[Math.max(0,Math.ceil(sorted.length*.9)-1)]||.01);}
export const signedBubbleScale=(value:number,domain:number)=>Number.isFinite(value)?Math.sign(value)*Math.sqrt(Math.min(1,Math.abs(value)/Math.max(.01,domain))):0;
export function selectQuadrantBubbles<T extends Bubble>(rows:T[],focus=true){return QUADRANTS.flatMap(q=>rows.filter(r=>r.quadrant===q.id&&Number.isFinite(r.netAmount)&&Number.isFinite(r.y)).sort((a,b)=>Math.abs(b.netAmount)-Math.abs(a.netAmount)||a.name.localeCompare(b.name)).slice(0,focus?4:Infinity));}
const left=(q:string)=>q==='流出放緩'||q==='加速流出',top=(q:string)=>q==='流出放緩'||q==='加速流入';
const labelInset=44;
function bounds(n:Positioned,width:number,height:number){const r=n.diameter/2;return {x0:(left(n.quadrant)?12:width/2+6)+r,x1:(left(n.quadrant)?width/2-6:width-12)-r,y0:(top(n.quadrant)?labelInset:height/2+8)+r,y1:(top(n.quadrant)?height/2-8:height-labelInset)-r};}
export function bubbleSpacingPass(nodes:Positioned[],gap=8){return nodes.every((a,i)=>nodes.slice(i+1).every(b=>Math.hypot(a.px-b.px,a.py-b.py)+1e-6>=a.diameter/2+b.diameter/2+gap));}
/** Project into the correct quadrant before separating pairs, including replay frames. */
function relax<T extends Positioned>(nodes:T[],width:number,height:number,passes=20){
 const ordered=[...nodes].sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
 const constrain=(n:T)=>{
  const box=bounds(n,width,height);
  n.px=clamp(n.px,box.x0,box.x1);
  n.py=clamp(n.py,box.y0,box.y1);
 };
 ordered.forEach(constrain);
 for(let round=0;round<passes;round++){
  let moved=false;
  for(let i=0;i<ordered.length;i++)for(let j=i+1;j<ordered.length;j++){
   const a=ordered[i],b=ordered[j];
   if(a.quadrant!==b.quadrant)continue;
   const dx=b.px-a.px,dy=b.py-a.py,distance=Math.hypot(dx,dy);
   const overlap=(a.diameter+b.diameter)/2+BUBBLE_GAP-distance;
   if(overlap<=0)continue;
   const step=(overlap+.01)/2;
   const x=distance?dx/distance*step:step*Math.SQRT1_2;
   const y=distance?dy/distance*step:step*Math.SQRT1_2;
   a.px-=x;a.py-=y;b.px+=x;b.py+=y;
   constrain(a);constrain(b);moved=true;
  }
  if(!moved)break;
 }
 return nodes;
}
/** Fixed compact canvas. All selected nodes fit without increasing height.
 * Four per quadrant; deterministic corner packing is a feasible fallback to collision relaxation. */
export function placeQuadrantBubbles<T extends Bubble>(rows:T[],focus=true,width=800,page=0,domains?:{amount:number;momentum:number;peak?:number},cohort?:readonly string[]){
 width=Number.isFinite(width)?Math.max(180,width):320;const height=width<=340?380:width<=760?400:420;
 const all=[...new Map(rows.filter(r=>r&&QUADRANTS.some(q=>q.id===r.quadrant)&&Number.isFinite(r.netAmount)&&Number.isFinite(r.y)).map(r=>[r.name,r])).values()],pages=Math.max(1,...QUADRANTS.map(q=>Math.ceil(all.filter(r=>r.quadrant===q.id).length/4))),currentPage=focus?0:Math.min(Math.max(0,page),pages-1);
 const pool=cohort?all.filter(r=>cohort.includes(r.name)):all;
 const names=QUADRANTS.flatMap(q=>pool.filter(r=>r.quadrant===q.id).sort((a,b)=>Math.abs(b.netAmount)-Math.abs(a.netAmount)||a.name.localeCompare(b.name)).slice(cohort?0:currentPage*4,cohort?4:currentPage*4+4).map(r=>r.name)),chosen=all.filter(r=>names.includes(r.name));
 const amount=Number.isFinite(domains?.amount)?Math.max(.01,domains!.amount):bubbleP90(chosen.map(r=>r.netAmount)),momentum=Number.isFinite(domains?.momentum)?Math.max(.01,domains!.momentum):bubbleP90(chosen.map(r=>Number.isFinite(r.acceleration)?r.acceleration!:50-r.y));
 // Preserve the two-by-two fallback in dense quadrants. In sparse layouts
 // allow one row or column per pair, with a 42px maximum radius.
 const capacity=Math.max(1,...QUADRANTS.map(q=>chosen.filter(n=>n.quadrant===q.id).length));
 const w=width/2-18,h=height/2-labelInset-8;
 const pair=(length:number)=>(length-BUBBLE_GAP)/2;
 const fit=capacity>2?Math.min(68,pair(w),pair(h)):
  capacity===2?Math.max(Math.min(pair(w),h),Math.min(w,pair(h))):Math.min(w,h);
 const maxDiameter=Math.min(84,.24*Math.min(width,height),fit);
 const minDiameter=Math.min(54,maxDiameter*.9);
 // P90 only controls compression. Do not clip the largest amounts to one size.
 const peak=Math.max(.01,Number.isFinite(domains?.peak)?domains!.peak!:0,...chosen.map(n=>Math.abs(n.netAmount)));
 const scaleMax=Math.log1p(8*peak/amount);
 const scale=(amountValue:number)=>Math.log1p(8*Math.abs(amountValue)/amount)/scaleMax;
 const nodes=chosen.map(r=>({...r,diameter:minDiameter+(maxDiameter-minDiameter)*scale(r.netAmount),px:0,py:0}));
 const project=()=>{for(const n of nodes){const b=bounds(n,width,height),sx=Math.abs(signedBubbleScale(n.netAmount,amount)),sy=Math.abs(signedBubbleScale(Number.isFinite(n.acceleration)?n.acceleration!:50-n.y,momentum));n.px=left(n.quadrant)?b.x1-sx*(b.x1-b.x0):b.x0+sx*(b.x1-b.x0);n.py=top(n.quadrant)?b.y1-sy*(b.y1-b.y0):b.y0+sy*(b.y1-b.y0);}};
 project();relax(nodes,width,height);
 if(!bubbleSpacingPass(nodes,BUBBLE_GAP))for(const q of QUADRANTS){
  const group=nodes.filter(n=>n.quadrant===q.id).sort((a,b)=>a.name.localeCompare(b.name));if(bubbleSpacingPass(group,BUBBLE_GAP))continue;
  const diameter=Math.max(...group.map(n=>n.diameter)),box=bounds({...group[0],diameter},width,height),slots=[{px:box.x0,py:box.y0},{px:box.x1,py:box.y0},{px:box.x0,py:box.y1},{px:box.x1,py:box.y1}];
  let best:number[]=[],cost=Infinity;
  const assign=(chosen:number[],remaining:number[])=>{if(chosen.length===group.length){const next=chosen.reduce((sum,slot,i)=>sum+(group[i].px-slots[slot].px)**2+(group[i].py-slots[slot].py)**2,0);if(next<cost){cost=next;best=chosen;}return;}for(const slot of remaining)assign([...chosen,slot],remaining.filter(s=>s!==slot));};assign([],[0,1,2,3]);for(let i=0;i<group.length;i++){group[i].px=slots[best[i]].px;group[i].py=slots[best[i]].py;}
 }
 return {nodes:nodes.map(n=>({...n,x:n.px/width*100,y:n.py/height*100})),height,width,pages,currentPage};
}
/** Never carry a stale position from a different quadrant into a new frame. */
export function separateAnimatedBubbles<T extends Positioned>(points:T[],_previous:T[],targets:T[],width:number,height:number):T[]{
 const inside=(n:T)=>{
  const box=bounds(n,width,height);
  return n.diameter>0&&n.px>=box.x0&&n.px<=box.x1&&n.py>=box.y0&&n.py<=box.y1;
 };
 if(points.every(inside)&&bubbleSpacingPass(points,8))return points;
 const next=relax(points.map(n=>({...n})),width,height,6);
 if(next.every(inside)&&bubbleSpacingPass(next,8))return next;
 return targets;
}
