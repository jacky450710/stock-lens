'use client';
import {useEffect,useRef,useState} from 'react';
type Point={id:string;px:number;py:number;diameter:number;[key:string]:any};
/** One stable identity per stock/sector; interrupted transitions start at the displayed point. */
export function useRotationMotion<T extends Point>(targets:T[],duration=900):T[]{
 const [points,setPoints]=useState<T[]>(targets),current=useRef<T[]>(targets);
 const signature=JSON.stringify(targets);
 useEffect(()=>{const from=new Map(current.current.map(p=>[p.id,p])),start=performance.now();let frame=0;const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 const tick=(now:number)=>{const t=reduced?1:Math.min(1,(now-start)/duration);const next=targets.map(to=>{const a=from.get(to.id)||to;return {...to,px:a.px+(to.px-a.px)*t,py:a.py+(to.py-a.py)*t,diameter:a.diameter+(to.diameter-a.diameter)*t};});current.current=next;setPoints(next);if(t<1)frame=requestAnimationFrame(tick);};frame=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame);
 },[signature,duration]);return points;
}
