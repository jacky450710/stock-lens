
'use client';
import {useEffect,useRef,useState} from 'react';
type Point={id:string;px:number;py:number;diameter:number};
/** Linear day-to-day motion; critically damped response for manual navigation. */
export function rotationMotionFrame<T extends Point>(from:T[],targets:T[],progress:number,linear=true):T[]{
 if(progress>=1)return targets;
 const t=Math.max(0,Math.min(1,progress)),p=linear?t:(1-(1+8*t)*Math.exp(-8*t))/(1-9*Math.exp(-8)),old=new Map(from.map(n=>[n.id,n]));
 return targets.map(to=>{const a=old.get(to.id)||to;return {...to,px:a.px+(to.px-a.px)*p,py:a.py+(to.py-a.py)*p,diameter:a.diameter+(to.diameter-a.diameter)*p};});
}
export function useRotationMotion<T extends Point>(targets:T[],duration=900,linear=true):T[]{
 const [points,setPoints]=useState<T[]>(targets),current=useRef<T[]>(targets),signature=JSON.stringify(targets);
 useEffect(()=>{
  const from=current.current,start=performance.now(),reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;let frame=0;
  const tick=(now:number)=>{const t=reduced?1:Math.min(1,(now-start)/Math.max(1,duration)),next=rotationMotionFrame(from,targets,t,linear);current.current=next;setPoints(next);if(t<1)frame=requestAnimationFrame(tick);};
  frame=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame);
 },[signature,duration,linear]);
 return points;
}
