// A monotone, sign-preserving axis. Small but valid signals stay visible without
// invented jitter or collision forces changing the financial coordinates.
export function bubbleAxisScale(values:number[]){
 const nonzero=values.map(Math.abs).filter(v=>Number.isFinite(v)&&v>0).sort((a,b)=>a-b);
 return Math.max(1e-9,nonzero[Math.floor((nonzero.length-1)*0.9)]||1e-9);
}
export function bubbleCoordinates(strength:number,acceleration:number,xScale:number,yScale:number,historyReady:boolean,mobile:boolean){
 const edge=mobile?15:7,span=50-edge;
 const axis=(v:number,scale:number)=>Math.max(-1,Math.min(1,Math.asinh(v/(scale*0.3))/Math.asinh(1/0.3)));
 return {x:50+axis(strength,xScale)*span,y:historyReady?50-axis(acceleration,yScale)*span:50};
}
