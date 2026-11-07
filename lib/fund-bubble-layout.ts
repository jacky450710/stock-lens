export const QUADRANTS=[{id:'加速流入',label:'漲潮',hint:'加速流入'},{id:'流入放緩',label:'輪動',hint:'流入但放緩'},{id:'流出放緩',label:'觀望',hint:'流出但放緩'},{id:'加速流出',label:'退潮',hint:'加速流出'}] as const;
type Bubble={name:string;quadrant:string;netAmount:number;x:number;y:number;size:number};
export function selectQuadrantBubbles<T extends Bubble>(rows:T[],focus=true){return QUADRANTS.flatMap(q=>rows.filter(r=>r.quadrant===q.id&&Number.isFinite(r.netAmount)&&Number.isFinite(r.y)).sort((a,b)=>Math.abs(b.netAmount)-Math.abs(a.netAmount)||a.name.localeCompare(b.name)).slice(0,focus?4:Infinity));}
/** Fixed four-quadrant canvas. All mode pages within quadrants instead of growing the mobile canvas. */
export function placeQuadrantBubbles<T extends Bubble>(rows:T[],focus=true,width=800,page=0){
 width=Math.max(280,width);const height=width<=760?420:620;
 const all=selectQuadrantBubbles(rows,false),pages=Math.max(1,...QUADRANTS.map(q=>Math.ceil(all.filter(r=>r.quadrant===q.id).length/4))),currentPage=focus?0:Math.min(Math.max(0,page),pages-1);
 const nodes=QUADRANTS.flatMap(q=>{const group=all.filter(r=>r.quadrant===q.id).slice(currentPage*4,currentPage*4+4),right=['加速流入','流入放緩'].includes(q.id),top=['加速流入','流出放緩'].includes(q.id),x0=right?width/2+8:8,x1=right?width-8:width/2-8,y0=top?54:height/2+30,y1=top?height/2-22:height-52,cell=(x1-x0)/2;
 return group.map((r,i)=>{const diameter=Math.max(48,Math.min(width<=760?84:104,cell-12,(y1-y0)/2-12,r.size*1.3)),px=x0+cell*(i%2+.5),py=y0+(y1-y0)*(Math.floor(i/2)+.5)/2;return {...r,diameter,px,py,x:px/width*100,y:py/height*100};});});return {nodes,height,width,pages,currentPage};}
