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
/** One set of symmetric scales for all sectors, including the entire replay window. */
export function flowScale(peak:number, typical:number){
 const max=Math.max(.01,peak);
 const unit=Math.max(.001,Math.min(max,typical)/12);
 const extent=Math.log1p(max/unit);
 const project=(v:number)=>Math.sign(v)*Math.log1p(Math.abs(v)/unit)/extent;
 const ticks=[-1,-.5,0,.5,1].map(fraction=>({
  fraction,value:Math.sign(fraction)*unit*Math.expm1(Math.abs(fraction)*extent),
 }));
 return {project,ticks};
}

export function distinctBaskets<T extends {name:string}>(rows:T[],members:(row:T)=>string[]){
 const seen=new Set<string>();
 return rows.filter(row=>{
  const ids=members(row);
  const key=ids.length?Array.from(new Set(ids)).sort().join(','):'name:'+row.name;
  if(seen.has(key))return false;
  seen.add(key);
  return true;
 });
}
export function selectQuadrantBubbles<T extends Bubble>(rows:T[],focus=true){
 return QUADRANTS.flatMap(q=>rows.filter(r=>r.quadrant===q.id&&Number.isFinite(r.netAmount)&&Number.isFinite(r.y))
  .sort((a,b)=>Math.abs(b.netAmount)-Math.abs(a.netAmount)||a.name.localeCompare(b.name)).slice(0,focus?4:Infinity));
}
const left=(q:string)=>q==='流出放緩'||q==='加速流出',top=(q:string)=>q==='流出放緩'||q==='加速流入';
const labelInset=44;
export function bubbleSpacingPass(nodes:Positioned[],gap=8){
 return nodes.every((a,i)=>nodes.slice(i+1).every(b=>Math.hypot(a.px-b.px,a.py-b.py)+1e-6>=(a.diameter+b.diameter)/2+gap));
}

function constrain(n:Positioned,width:number,height:number,crossing:boolean){
 const r=n.diameter/2;
 n.px=clamp(n.px,(crossing||left(n.quadrant)?12:width/2+6)+r,(crossing||!left(n.quadrant)?width-12:width/2-6)-r);
 n.py=clamp(n.py,(crossing||top(n.quadrant)?labelInset:height/2+8)+r,(crossing||!top(n.quadrant)?height-labelInset:height/2-8)-r);
}

// Project only colliding pairs apart. While interpolating, do not snap to the
// destination quadrant on the first frame of a sign change.
function repel(nodes:Positioned[],width:number,height:number,crossing=false){
 for(const n of nodes)constrain(n,width,height,crossing);
 for(let pass=0;pass<(crossing?16:48);pass++){
  let moved=false;
  for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){
   const a=nodes[i],b=nodes[j];
   const dx=b.px-a.px,dy=b.py-a.py,dist=Math.hypot(dx,dy);
   const overlap=(a.diameter+b.diameter)/2+BUBBLE_GAP-dist;
   if(overlap<.01)continue;
   const angle=(i*5+j)*2.39996;
   const sx=(dist?dx/dist:Math.cos(angle))*overlap*.55;
   const sy=(dist?dy/dist:Math.sin(angle))*overlap*.55;
   a.px-=sx;a.py-=sy;b.px+=sx;b.py+=sy;
   constrain(a,width,height,crossing);constrain(b,width,height,crossing);
   moved=true;
  }
  if(!moved)return;
 }
}

function settle(group:Positioned[],width:number,height:number){
 if(!group.length)return;
 const seeds=group.map(n=>({...n}));
 repel(group,width,height);
 if(bubbleSpacingPass(group))return;
 // Break collinear jams by fanning out about the observations' centroid.
 // Try rotated starts, keeping the valid layout closest to the original data.
 const center=(key:'px'|'py')=>seeds.reduce((sum,p)=>sum+p[key],0)/seeds.length;
 const cx=center('px'),cy=center('py');
 const radius=Math.max(...group.map(n=>n.diameter))+BUBBLE_GAP;
 let best=Infinity;
 for(let k=0;k<12;k++){
  const trial=seeds.map((n,i)=>{
   const angle=2*Math.PI*i/seeds.length+k*2.39996;
   return {...n,px:cx+(n.px-cx)*.35+radius*Math.cos(angle),py:cy+(n.py-cy)*.35+radius*Math.sin(angle)};
  });
  repel(trial,width,height);
  if(!bubbleSpacingPass(trial))continue;
  const cost=trial.reduce((sum,p,i)=>sum+(p.px-seeds[i].px)**2+(p.py-seeds[i].py)**2,0);
  if(cost<best){
   best=cost;
   trial.forEach((p,i)=>{group[i].px=p.px;group[i].py=p.py;});
  }
 }
}

type Domains={amount:number;momentum:number;peak?:number;changePeak?:number};
export function placeQuadrantBubbles<T extends Bubble>(rows:T[],focus=true,width=800,page=0,domains?:Domains,cohort?:readonly string[],pin?:string){
 width=Number.isFinite(width)?Math.max(180,width):320;
 const height=width<=340?380:width<=760?400:420;
 const all=Array.from(new Map(rows.filter(Boolean).map(n=>[n.name,n])).values());
 const pool=selectQuadrantBubbles(cohort?all.filter(n=>cohort.includes(n.name)):all,false);
 const groups=QUADRANTS.map(q=>pool.filter(n=>n.quadrant===q.id));
 const pages=Math.max(1,...groups.map(g=>Math.ceil(g.length/4)));
 const currentPage=focus||cohort?0:clamp(page,0,pages-1);
 const shown=groups.map(group=>{
  const subset=group.slice(currentPage*4,currentPage*4+4);
  const pinned=group.find(n=>n.name===pin);
  if(pinned&&!subset.includes(pinned))subset.splice(3,1,pinned);
  return subset;
 });
 const chosen=new Set(shown.flat());
 const change=(n:T)=>Number.isFinite(n.acceleration)?n.acceleration!:50-n.y;
 const peak=Math.max(.01,domains?.peak||0,...pool.map(n=>Math.abs(n.netAmount)));
 const changePeak=Math.max(.01,domains?.changePeak||0,...pool.map(n=>Math.abs(change(n))));
 const xScale=flowScale(peak,domains?.amount??bubbleP90(pool.map(n=>n.netAmount)));
 const yScale=flowScale(changePeak,domains?.momentum??bubbleP90(pool.map(change)));
 const capacity=Math.max(1,...shown.map(group=>group.length));
 const w=width/2-18,h=height/2-labelInset-8;
 const pair=(length:number)=>(length-BUBBLE_GAP)/2;
 const fit=capacity>2?Math.min(68,pair(w),pair(h)):
  capacity===2?Math.max(Math.min(pair(w),h),Math.min(w,pair(h))):Math.min(w,h);
 const maxDiameter=Math.min(84,.24*Math.min(width,height),fit);
 const minDiameter=Math.min(50,maxDiameter*.9);
 const x=(v:number)=>width/2+v*(width/2-12);
 const y=(v:number)=>height/2-v*(height/2-labelInset);
 const nodes=all.filter(n=>chosen.has(n)).map(n=>{
  const anchorX=x(xScale.project(n.netAmount)),anchorY=y(yScale.project(change(n)));
  const diameter=minDiameter+(maxDiameter-minDiameter)*Math.sqrt(Math.abs(n.netAmount)/peak);
  return {...n,anchorX,anchorY,px:anchorX,py:anchorY,diameter};
 });
 for(const q of QUADRANTS)settle(nodes.filter(n=>n.quadrant===q.id).sort((a,b)=>a.name.localeCompare(b.name)),width,height);
 return {nodes:nodes.map(n=>({...n,x:n.anchorX/width*100,y:n.anchorY/height*100})),height,width,pages,currentPage,
  xTicks:xScale.ticks.map(t=>({...t,position:x(t.fraction)})),yTicks:yScale.ticks.map(t=>({...t,position:y(t.fraction)}))};
}

export function separateAnimatedBubbles<T extends Positioned>(points:T[],previous:T[],targets:T[],width:number,height:number):T[]{
 if(points.every((p,i)=>p.px===targets[i]?.px&&p.py===targets[i]?.py))return targets;
 const next=points.map(n=>({...n}));
 repel(next,width,height,previous.length>0);
 if(bubbleSpacingPass(next))return next;
 // During a dense crossing reduce only the in-flight radii, never the data positions.
 const scale=next.reduce((min,a,i)=>next.slice(i+1).reduce((s,b)=>Math.min(s,
  (Math.hypot(a.px-b.px,a.py-b.py)-8)*2/(a.diameter+b.diameter)),min),1);
 if(scale<.65)return targets;
 return next.map(n=>({...n,diameter:n.diameter*scale}));
}
