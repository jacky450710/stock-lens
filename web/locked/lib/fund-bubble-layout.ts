export const QUADRANTS=[{id:'加速流入',label:'漲潮',hint:'加速流入'},{id:'流入放緩',label:'輪動',hint:'流入但放緩'},{id:'流出放緩',label:'觀望',hint:'流出但放緩'},{id:'加速流出',label:'退潮',hint:'加速流出'}] as const;
type Bubble={name:string;quadrant:string;netAmount:number;x:number;y:number;size:number};
export function selectQuadrantBubbles<T extends Bubble>(rows:T[],focus=true){return QUADRANTS.flatMap(q=>rows.filter(r=>r.quadrant===q.id&&Number.isFinite(r.netAmount)&&Number.isFinite(r.y)).sort((a,b)=>Math.abs(b.netAmount)-Math.abs(a.netAmount)||a.name.localeCompare(b.name)).slice(0,focus?4:Infinity));}
/** Fixed domain projection. Identity and coordinates never depend on daily rank or collisions. */
export function placeQuadrantBubbles<T extends Bubble>(rows:T[],focus=true,width=800,page=0,domains?:{amount:number;momentum:number},cohort?:readonly string[]){
 width=Number.isFinite(width)?Math.max(280,width):320;const height=width<=760?420:620;
 const all=rows.filter(r=>Number.isFinite(r.netAmount)&&Number.isFinite(r.y)),pages=Math.max(1,...QUADRANTS.map(q=>Math.ceil(all.filter(r=>r.quadrant===q.id).length/4))),currentPage=focus?0:Math.min(Math.max(0,page),pages-1);
 const names=cohort||QUADRANTS.flatMap(q=>all.filter(r=>r.quadrant===q.id).sort((a,b)=>Math.abs(b.netAmount)-Math.abs(a.netAmount)||a.name.localeCompare(b.name)).slice(currentPage*4,currentPage*4+4).map(r=>r.name));
 const amount=Math.max(.01,(Number.isFinite(domains?.amount)?domains!.amount:undefined)??Math.max(...all.map(r=>Math.abs(r.netAmount)),1)),momentum=Math.max(.01,(Number.isFinite(domains?.momentum)?domains!.momentum:undefined)??Math.max(...all.map(r=>Math.abs(r.y-50)),1));
 const nodes=all.filter(r=>names.includes(r.name)).map(r=>{const diameter=38+26*Math.sqrt(Math.min(1,Math.abs(r.netAmount)/amount)),px=width/2+Math.max(-1,Math.min(1,r.netAmount/amount))*(width/2-48),py=height/2+Math.max(-1,Math.min(1,(r.y-50)/momentum))*(height/2-64);return {...r,diameter,px,py,x:px/width*100,y:py/height*100};});
 return {nodes,height,width,pages,currentPage};
}
