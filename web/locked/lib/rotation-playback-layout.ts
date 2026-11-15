import type {rotationFrames} from './today-dashboard-model';
type Frames=ReturnType<typeof rotationFrames>;
export type RotationNode=Frames[number]['nodes'][number];
/** A fixed cohort prevents a daily top-N reorder from replacing animated bubbles. */
export function rotationCohort(frames:Frames,limit=10){
 const scores=new Map<string,number>();
 for(const frame of frames)for(const node of frame.nodes)scores.set(node.name,Math.max(scores.get(node.name)||0,Math.abs(node.netAmount)));
 return [...scores].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,limit).map(([name])=>name);
}
/** Immutable identity: taxonomy name, never date, rank, quadrant or list position. */
export const rotationSectorId=(name:string)=>'sector:'+name;
/** P95 absolute values from only the visible cohort, fixed over the whole replay. */
export function rotationDomains(frames:Frames,names:readonly string[]){
 const visible=new Set(names),nodes=frames.slice(-20).flatMap(f=>f.nodes.filter(n=>visible.has(n.name)));
 const p95=(values:number[])=>{const sorted=values.filter(Number.isFinite).map(Math.abs).sort((a,b)=>a-b);return Math.max(1,sorted[Math.max(0,Math.ceil(sorted.length*.95)-1)]||0);};
 return {amount:p95(nodes.map(n=>n.netAmount)),acceleration:p95(nodes.map(n=>n.acceleration))};
}
/** Signed sqrt expands mainstream amounts; outliers clamp at85% of the padded axis.
 * Fixed whole-replay domain. Daily data values stay unchanged. */
export const rotationCoordinate=(value:number,domain:number)=>Math.sign(value)*.85*Math.sqrt(Math.min(1,Math.abs(value)/Math.max(1,domain)));
/** Data projection with deterministic local collision relaxation, never fixed grid slots.
 * Values and quadrant signs stay unchanged; displayed coordinates include visual separation. */
export function playbackLayout(nodes:RotationNode[],width:number,scales:{amount:number;acceleration:number},compact=false){
 width=Math.max(280,width);const height=width<600?430:500,maxAmount=Math.max(1,scales.amount),maxAcceleration=Math.max(1,scales.acceleration);
 const maxDiameter=Math.min(compact?94:88,width*.26),minDiameter=compact?30:38,spanX=width/2-12-maxDiameter/2,spanY=height/2-48-maxDiameter/2;
 const projected=nodes.map(n=>({...n,id:rotationSectorId(n.name),diameter:minDiameter+(maxDiameter-minDiameter)*Math.sqrt(Math.min(1,Math.abs(n.netAmount)/maxAmount)),px:width/2+rotationCoordinate(n.netAmount,maxAmount)*spanX,py:height/2-rotationCoordinate(n.acceleration,maxAcceleration)*spanY}));
 // Continuous data projection with gentle deterministic separation; no grid slots.
 const clamp=(n:typeof projected[number])=>{const r=n.diameter/2+5,margin=compact?12:16;const right=n.netAmount>=0,top=n.acceleration>=0;n.px=Math.max(right?width/2+r:margin+r,Math.min(right?width-margin-r:width/2-r,n.px));n.py=Math.max(top?42+r:height/2+r,Math.min(top?height/2-r:height-32-r,n.py));};
 const ordered=[...projected].sort((a,b)=>a.id.localeCompare(b.id));
 for(const right of [true,false])for(const top of [true,false]){const group=ordered.filter(n=>(n.netAmount>=0)===right&&(n.acceleration>=0)===top),area=group.reduce((s,n)=>s+Math.PI*(n.diameter/2)**2,0),capacity=(width/2-32)*(height/2-78)*.36,ratio=Math.min(1,Math.sqrt(capacity/Math.max(1,area)));for(const n of group)n.diameter=Math.max(22,n.diameter*ratio);}
 for(const [i,n] of ordered.entries()){n.px+=Math.cos(i*2.399963)*.01;n.py+=Math.sin(i*2.399963)*.01;clamp(n);}
 for(let pass=0;pass<8;pass++){
 for(let step=0;step<(compact?50:160);step++)for(let i=0;i<ordered.length;i++)for(let j=i+1;j<ordered.length;j++){
  const a=ordered[i],b=ordered[j];if(Math.sign(a.netAmount)!==Math.sign(b.netAmount)||Math.sign(a.acceleration)!==Math.sign(b.acceleration))continue;
  let dx=b.px-a.px,dy=b.py-a.py,dist=Math.hypot(dx,dy),need=(a.diameter+b.diameter)/2+5;
  if(dist>=need)continue;if(Math.abs(dy)<.1){dy=(i+j)%2?1:-1;dist=Math.hypot(dx,dy);}if(dist<.001){dx=a.id.localeCompare(b.id)>0?1:-1;dy=.7;dist=Math.hypot(dx,dy);}const push=(need-dist)*.3;a.px-=dx/dist*push;a.py-=dy/dist*push;b.px+=dx/dist*push;b.py+=dy/dist*push;clamp(a);clamp(b);
 }
 const crowded=new Set<typeof projected[number]>();for(let i=0;i<ordered.length;i++)for(let j=i+1;j<ordered.length;j++){const a=ordered[i],b=ordered[j];if(Math.hypot(a.px-b.px,a.py-b.py)<(a.diameter+b.diameter)/2){crowded.add(a);crowded.add(b);}}
 if(!crowded.size)break;for(const n of crowded){n.diameter=Math.max(22,n.diameter*.94);clamp(n);}
 }
 return {nodes:projected,height,width};
}
export function rotationLabel(name:string){return name.replace('客製化 ASIC／矽智財','ASIC／矽智財').replace('高階 PCB／IC 載板','PCB／載板').replace('銅箔基板 CCL','CCL 銅箔基板').replace('及能源管理','管理').replace('先進製程','').replace('半導體','').replace('／伺服器代工','伺服器').replace('高速網路','').replace('零組件','').replace('DRAM／記憶體','DRAM 記憶體');}
