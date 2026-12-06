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
/** Continuous data projection. No daily collision solver, grid or quadrant displacement. */
export function playbackLayout(nodes:RotationNode[],width:number,scales:{amount:number;acceleration:number},compact=false){
 width=Number.isFinite(width)?Math.max(280,width):320;const height=width<600?430:500,maxAmount=Number.isFinite(scales.amount)?Math.max(1,scales.amount):1,maxAcceleration=Number.isFinite(scales.acceleration)?Math.max(1,scales.acceleration):1;
 const maxDiameter=Math.min(compact?94:88,width*.26),minDiameter=compact?30:38,spanX=width/2-12-maxDiameter/2,spanY=height/2-48-maxDiameter/2;
 const projected=nodes.filter(n=>n&&typeof n.name==='string'&&Number.isFinite(n.netAmount)&&Number.isFinite(n.acceleration)).map(n=>({...n,id:rotationSectorId(n.name),diameter:minDiameter+(maxDiameter-minDiameter)*Math.sqrt(Math.min(1,Math.abs(n.netAmount)/maxAmount)),px:width/2+rotationCoordinate(n.netAmount,maxAmount)*spanX,py:height/2-rotationCoordinate(n.acceleration,maxAcceleration)*spanY}));
 return {nodes:projected,height,width};
}
export function rotationLabel(name:string){return name.replace('客製化 ASIC／矽智財','ASIC／矽智財').replace('高階 PCB／IC 載板','PCB／載板').replace('銅箔基板 CCL','CCL 銅箔基板').replace('及能源管理','管理').replace('先進製程','').replace('半導體','').replace('／伺服器代工','伺服器').replace('高速網路','').replace('零組件','').replace('DRAM／記憶體','DRAM 記憶體');}
