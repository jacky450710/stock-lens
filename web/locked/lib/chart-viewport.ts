export type ChartViewport={start:number;count:number};
export function clampViewport(view:ChartViewport,total:number):ChartViewport{
 if(total<=0)return {start:0,count:0};
 const count=Math.min(total,Math.max(Math.min(8,total),Math.round(view.count)));
 return {start:Math.max(0,Math.min(total-count,Math.round(view.start))),count};
}
export function resetViewport(total:number,count:number){return clampViewport({start:total-count,count},total);}
export function zoomViewport(view:ChartViewport,total:number,factor:number,anchor=.5){
 if(!(factor>0)||!Number.isFinite(factor))return view;
 const center=view.start+Math.max(0,Math.min(1,anchor))*(view.count-1),count=clampViewport({start:view.start,count:view.count/factor},total).count;
 return clampViewport({start:center-Math.max(0,Math.min(1,anchor))*(count-1),count},total);
}
export function panViewport(view:ChartViewport,total:number,pixels:number,width:number){return width>0?clampViewport({...view,start:view.start-pixels/width*view.count},total):view;}
export function viewportBarIndex(view:ChartViewport,position:number){return view.start+Math.max(0,Math.min(view.count-1,Math.round(position*(view.count-1))));}
