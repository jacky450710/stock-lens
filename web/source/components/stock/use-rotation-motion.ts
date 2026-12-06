
'use client';
import {useEffect,useRef,useState} from 'react';
type Point={id:string;px:number;py:number;diameter:number};
export const finiteMotionPoint=(p:Point|undefined|null):p is Point=>!!p&&typeof p.id==='string'&&Number.isFinite(p.px)&&Number.isFinite(p.py)&&Number.isFinite(p.diameter)&&p.diameter>0;
/** Never emit invalid SVG geometry. A missing observation keeps its last known location during playback. */
export function rotationMotionFrame<T extends Point>(from:T[],targets:T[],progress:number,linear=true,retainMissing=false):T[]{
 const old=new Map(from.filter(finiteMotionPoint).map(n=>[n.id,n]));
 const t=Number.isFinite(progress)?Math.max(0,Math.min(1,progress)):0,p=linear?t:(1-(1+8*t)*Math.exp(-8*t))/(1-9*Math.exp(-8));
 const seen=new Set<string>(),next:T[]=[];
 for(const target of targets){if(!target||typeof target.id!=='string'||seen.has(target.id))continue;seen.add(target.id);const previous=old.get(target.id),to=finiteMotionPoint(target)?target:previous;if(!to)continue;const a=previous||to;next.push(t>=1?to:{...to,px:a.px*(1-p)+to.px*p,py:a.py*(1-p)+to.py*p,diameter:a.diameter*(1-p)+to.diameter*p});}
 if(retainMissing)for(const [id,point]of old)if(!seen.has(id))next.push(point);
 return next.filter(finiteMotionPoint);
}
export function useRotationMotion<T extends Point>(targets:T[],duration=900,linear=true,resolveFrame?:(points:T[],previous:T[],targets:T[])=>T[],retainMissing?:boolean):T[]{
 const [points,setPoints]=useState<T[]>(()=>targets.filter(finiteMotionPoint)),current=useRef(points),signature=JSON.stringify(targets),resolver=useRef(resolveFrame);resolver.current=resolveFrame;
 useEffect(()=>{
  const from=current.current,start=performance.now(),reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true,ms=Number.isFinite(duration)?Math.max(1,duration):650;let frame=0,cancelled=false;
  const tick=(now:number)=>{if(cancelled)return;const t=reduced?1:Math.min(1,Math.max(0,(now-start)/ms)),raw=rotationMotionFrame(from,targets,t,linear,retainMissing??linear),next=resolver.current?resolver.current(raw,current.current,targets):raw;current.current=next;setPoints(next);if(t<1)frame=requestAnimationFrame(tick);};
  frame=requestAnimationFrame(tick);return()=>{cancelled=true;cancelAnimationFrame(frame);};
 },[signature,duration,linear,retainMissing]);
 return points;
}
