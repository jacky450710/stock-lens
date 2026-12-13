export const QUADRANTS=[{id:'加速流入',label:'漲潮',hint:'加速流入'},{id:'流入放緩',label:'輪動',hint:'流入但放緩'},{id:'流出放緩',label:'觀望',hint:'流出但放緩'},{id:'加速流出',label:'退潮',hint:'加速流出'}] as const;
type Bubble={name:string;quadrant:string;netAmount:number;x:number;y:number;size:number;acceleration?:number};
type Positioned={name:string;quadrant:string;px:number;py:number;diameter:number};
export const BUBBLE_GAP=9;
const clamp=(n:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,n));
export function bubbleP90(values:number[]){const sorted=values.filter(Number.isFinite).map(Math.abs).sort((a,b)=>a-b);return Math.max(.01,sorted[Math.max(0,Math.ceil(sorted.length*.9)-1)]||.01);}
export const signedBubbleScale=(value:number,domain:number)=>Number.isFinite(value)?Math.sign(value)*Math.sqrt(Math.min(1,Math.abs(value)/Math.max(.01,domain))):0;
export function selectQuadrantBubbles<T extends Bubble>(rows:T[],focus=true){return QUADRANTS.flatMap(q=>rows.filter(r=>r.quadrant===q.id&&Number.isFinite(r.netAmount)&&Number.isFinite(r.y)).sort((a,b)=>Math.abs(b.netAmount)-Math.abs(a.netAmount)||a.name.localeCompare(b.name)).slice(0,focus?4:Infinity));}
const left=(q:string)=>q==='流出放緩'||q==='加速流出',top=(q:string)=>q==='流出放緩'||q==='加速流入';
function bounds(n:Positioned,width:number,height:number){const r=n.diameter/2;return {x0:(left(n.quadrant)?12:width/2+6)+r,x1:(left(n.quadrant)?width/2-6:width-12)-r,y0:(top(n.quadrant)?36:height/2+8)+r,y1:(top(n.quadrant)?height/2-8:height-36)-r};}
export function bubbleSpacingPass(nodes:Positioned[],gap=8){return nodes.every((a,i)=>nodes.slice(i+1).every(b=>Math.hypot(a.px-b.px,a.py-b.py)+1e-6>=a.diameter/2+b.diameter/2+gap));}
/** Stable pair order and name-derived direction: no random jitter. Always at least60 sweeps. */
function relax<T extends Positioned>(nodes:T[],width:number,height:number){
 const ordered=[...nodes].sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
 const constrain=(n:T)=>{const b=bounds(n,width,height);n.px=clamp(n.px,b.x0,b.x1);n.py=clamp(n.py,b.y0,b.y1);};
 for(let round=0;round<60;round++){for(let i=0;i<ordered.length;i++)for(let j=i+1;j<ordered.length;j++){const a=ordered[i],b=ordered[j];if(a.quadrant!==b.quadrant)continue;let dx=b.px-a.px,dy=b.py-a.py,dist=Math.hypot(dx,dy),required=(a.diameter+b.diameter)/2+BUBBLE_GAP;if(dist>=required)continue;if(dist<1e-7){let hash=0;for(const c of a.name+'|'+b.name)hash=(hash*31+c.charCodeAt(0))>>>0;const angle=(hash%360)*Math.PI/180;dx=Math.cos(angle);dy=Math.sin(angle);dist=1;}const move=(required-Math.hypot(b.px-a.px,b.py-a.py)+.01)/2;a.px-=dx/dist*move;a.py-=dy/dist*move;b.px+=dx/dist*move;b.py+=dy/dist*move;constrain(a);constrain(b);}for(const n of ordered)constrain(n);}
 return nodes;
}
/** Fixed compact canvas. All selected nodes fit without increasing height.
 * Four per quadrant; deterministic corner packing is a feasible fallback to collision relaxation. */
export function placeQuadrantBubbles<T extends Bubble>(rows:T[],focus=true,width=800,page=0,domains?:{amount:number;momentum:number},cohort?:readonly string[]){
 width=Number.isFinite(width)?Math.max(180,width):320;const height=width<=340?380:width<=760?400:420;
 const all=rows.filter(r=>r&&QUADRANTS.some(q=>q.id===r.quadrant)&&Number.isFinite(r.netAmount)&&Number.isFinite(r.y)),pages=Math.max(1,...QUADRANTS.map(q=>Math.ceil(all.filter(r=>r.quadrant===q.id).length/4))),currentPage=focus?0:Math.min(Math.max(0,page),pages-1);
 const pool=cohort?all.filter(r=>cohort.includes(r.name)):all;
 const names=QUADRANTS.flatMap(q=>pool.filter(r=>r.quadrant===q.id).sort((a,b)=>Math.abs(b.netAmount)-Math.abs(a.netAmount)||a.name.localeCompare(b.name)).slice(cohort?0:currentPage*4,cohort?4:currentPage*4+4).map(r=>r.name)),chosen=all.filter(r=>names.includes(r.name));
 const amount=Number.isFinite(domains?.amount)?Math.max(.01,domains!.amount):bubbleP90(chosen.map(r=>r.netAmount)),momentum=Number.isFinite(domains?.momentum)?Math.max(.01,domains!.momentum):bubbleP90(chosen.map(r=>Number.isFinite(r.acceleration)?r.acceleration!:50-r.y));
 const maxRadius=Math.min(30,Math.min(width,height)*.12);
 const maxDiameter=Math.max(24,Math.min(maxRadius*2,(width/2-18-BUBBLE_GAP)/2,(height/2-44-BUBBLE_GAP)/2)),minDiameter=Math.min(40,maxDiameter-8);
 const nodes=chosen.map(r=>({...r,diameter:minDiameter+(maxDiameter-minDiameter)*Math.sqrt(Math.min(1,Math.abs(r.netAmount)/amount)),px:0,py:0}));
 const project=()=>{for(const n of nodes){const b=bounds(n,width,height),sx=Math.abs(signedBubbleScale(n.netAmount,amount)),sy=Math.abs(signedBubbleScale(Number.isFinite(n.acceleration)?n.acceleration!:50-n.y,momentum));n.px=left(n.quadrant)?b.x1-sx*(b.x1-b.x0):b.x0+sx*(b.x1-b.x0);n.py=top(n.quadrant)?b.y1-sy*(b.y1-b.y0):b.y0+sy*(b.y1-b.y0);}};
 project();relax(nodes,width,height);
 if(!bubbleSpacingPass(nodes,BUBBLE_GAP))for(const q of QUADRANTS){
  const group=nodes.filter(n=>n.quadrant===q.id).sort((a,b)=>a.name.localeCompare(b.name));if(!group.length)continue;
  const diameter=Math.max(...group.map(n=>n.diameter)),r=diameter/2,box=bounds({...group[0],diameter},width,height),slots=[{px:box.x0,py:box.y0},{px:box.x1,py:box.y0},{px:box.x0,py:box.y1},{px:box.x1,py:box.y1}];
  let best:number[]=[],cost=Infinity;
  const assign=(chosen:number[],remaining:number[])=>{if(chosen.length===group.length){const next=chosen.reduce((sum,slot,i)=>sum+(group[i].px-slots[slot].px)**2+(group[i].py-slots[slot].py)**2,0);if(next<cost){cost=next;best=chosen;}return;}for(const slot of remaining)assign([...chosen,slot],remaining.filter(s=>s!==slot));};assign([],[0,1,2,3]);for(let i=0;i<group.length;i++){group[i].px=slots[best[i]].px;group[i].py=slots[best[i]].py;}
 }
 return {nodes:nodes.map(n=>({...n,x:n.px/width*100,y:n.py/height*100})),height,width,pages,currentPage};
}
/** Resolve moving-frame crossings without changing the settled quadrant layout.
 * If a dense crossing is infeasible, keep a known safe frame instead of overlapping labels. */
export function separateAnimatedBubbles<T extends Positioned>(points:T[],previous:T[],targets:T[],width:number,height:number):T[]{
 const valid=(items:T[])=>items.every(n=>Number.isFinite(n.px)&&Number.isFinite(n.py)&&Number.isFinite(n.diameter)&&n.diameter>0&&n.px-n.diameter/2>=8&&n.px+n.diameter/2<=width-8&&n.py-n.diameter/2>=8&&n.py+n.diameter/2<=height-8)&&bubbleSpacingPass(items,8);
 if(valid(points))return points;
 const next=points.map(n=>({...n}));
 for(let round=0;round<60;round++)for(let i=0;i<next.length;i++){
  const a=next[i];for(let j=i+1;j<next.length;j++){const b=next[j];let dx=b.px-a.px,dy=b.py-a.py,d=Math.hypot(dx,dy);const need=(a.diameter+b.diameter)/2+BUBBLE_GAP;if(d>=need)continue;if(d<1e-7){dx=(i+j)%2?1:0;dy=dx?0:1;d=1;}const shift=(need-Math.hypot(b.px-a.px,b.py-a.py)+.01)/2;a.px-=dx/d*shift;a.py-=dy/d*shift;b.px+=dx/d*shift;b.py+=dy/d*shift;}
  a.px=clamp(a.px,12+a.diameter/2,width-12-a.diameter/2);a.py=clamp(a.py,12+a.diameter/2,height-12-a.diameter/2);
 }
 if(valid(next))return next;if(valid(previous))return previous;return targets;
}
