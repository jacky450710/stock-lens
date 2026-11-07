export const QUADRANTS=[{id:'加速流入',label:'漲潮',hint:'加速流入'},{id:'流入放緩',label:'輪動',hint:'流入但放緩'},{id:'流出放緩',label:'觀望',hint:'流出但放緩'},{id:'加速流出',label:'退潮',hint:'加速流出'}] as const;
type Bubble={name:string;quadrant:string;netAmount:number;x:number;y:number;size:number};
export function selectQuadrantBubbles<T extends Bubble>(rows:T[],focus=true){return QUADRANTS.flatMap(q=>rows.filter(r=>r.quadrant===q.id&&Number.isFinite(r.netAmount)&&Number.isFinite(r.y)).sort((a,b)=>Math.abs(b.netAmount)-Math.abs(a.netAmount)||a.name.localeCompare(b.name)).slice(0,focus?4:Infinity));}
/** Signed amount/momentum targets; bounded deterministic relaxation, never a scrolling canvas. */
export function placeQuadrantBubbles<T extends Bubble>(rows:T[],focus=true,width=800,page=0){
 width=Math.max(280,width);const height=width<=760?420:620;
 const all=selectQuadrantBubbles(rows,false),pages=Math.max(1,...QUADRANTS.map(q=>Math.ceil(all.filter(r=>r.quadrant===q.id).length/4))),currentPage=focus?0:Math.min(Math.max(0,page),pages-1),maxAmount=Math.max(1,...all.map(r=>Math.abs(r.netAmount))),maxMomentum=Math.max(1,...all.map(r=>Math.abs(r.y-50)));
 const nodes=QUADRANTS.flatMap(q=>{const group=all.filter(r=>r.quadrant===q.id).slice(currentPage*4,currentPage*4+4),right=['加速流入','流入放緩'].includes(q.id),top=['加速流入','流出放緩'].includes(q.id),box={x0:right?width/2+6:12,x1:right?width-12:width/2-6,y0:top?52:height/2+12,y1:top?height/2-12:height-52};
 // Four large circles cannot fit in every narrow quadrant: cap by actual available area.
 const cap=Math.min(88,(box.x1-box.x0)/2-6,(box.y1-box.y0)/2-6),clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n));
 const n=group.map(r=>{const weight=Math.sqrt(Math.abs(r.netAmount)/maxAmount),diameter=48+(Math.max(48,cap)-48)*weight,radius=diameter/2,tx=right?box.x0+(box.x1-box.x0)*(.18+.68*weight):box.x1-(box.x1-box.x0)*(.18+.68*weight),momentum=Math.abs(r.y-50)/maxMomentum,ty=top?box.y1-(box.y1-box.y0)*(.18+.68*momentum):box.y0+(box.y1-box.y0)*(.18+.68*momentum);return {...r,diameter,px:clamp(tx,box.x0+radius,box.x1-radius),py:clamp(ty,box.y0+radius,box.y1-radius)};});
 const bounds=()=>{for(const a of n){const r=a.diameter/2;a.px=clamp(a.px,box.x0+r,box.x1-r);a.py=clamp(a.py,box.y0+r,box.y1-r);}};
 for(let step=0;step<180;step++){for(let i=0;i<n.length;i++)for(let j=i+1;j<n.length;j++){const a=n[i],b=n[j];let dx=b.px-a.px,dy=b.py-a.py;if(Math.hypot(dx,dy)<.01){dx=(j-i)%2?.3:-.3;dy=.5;}const d=Math.hypot(dx,dy),gap=(a.diameter+b.diameter)/2+8;if(d<gap){const push=(gap-d)/2+.01;a.px-=dx/d*push;b.px+=dx/d*push;a.py-=dy/d*push;b.py+=dy/d*push;}}bounds();}
 // Tight or identical targets can jam at an edge. Four staggered capacity-safe
 // anchors provide a deterministic feasible start, then relax toward the data.
 if(n.some((a,i)=>n.some((b,j)=>j>i&&Math.hypot(a.px-b.px,a.py-b.py)<(a.diameter+b.diameter)/2+7.9))){n.forEach((a,i)=>{const maxRadius=Math.max(...n.map(b=>b.diameter/2)),lx=box.x0+maxRadius,rx=box.x1-maxRadius,uy=box.y0+maxRadius,ly=box.y1-maxRadius;a.px=i%2?rx:lx;a.py=Math.floor(i/2)?ly:uy;const room=Math.max(0,(box.y1-box.y0)/2-maxRadius-8);a.py+=((i%2?1:-1)*Math.min(room,5+i*2));});bounds();}
 return n.map(r=>({...r,x:r.px/width*100,y:r.py/height*100}));});return {nodes,height,width,pages,currentPage};}
