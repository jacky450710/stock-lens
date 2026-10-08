'use client';
import {useCallback,useEffect,useState,type ReactNode} from 'react';
export function useChartWidth(){const [element,setElement]=useState<HTMLDivElement|null>(null),[width,setWidth]=useState(320),ref=useCallback((el:HTMLDivElement|null)=>setElement(el),[]);useEffect(()=>{if(!element)return;const update=()=>{if(element.clientWidth>0)setWidth(element.clientWidth)};update();const observer=new ResizeObserver(update);observer.observe(element);return()=>observer.disconnect()},[element]);return {ref,width};}
export function ChartFrame({title,date,children,className=''}:{title:string;date?:string|null;children:ReactNode;className?:string}){return <section className={'panel visual-card '+className}><div className="panel-head"><h2>{title}</h2>{date&&<span>{date}</span>}</div><div className="visual-body">{children}</div></section>}
export function ChartRanges({options,value,onChange,label}:{options:readonly number[];value:number;onChange:(v:number)=>void;label:'日'|'M'}){return <div className="visual-ranges" aria-label="圖表期間">{options.map(v=><button type="button" key={v} aria-pressed={v===value} onClick={()=>onChange(v)}>{v}{label}</button>)}</div>}
export function chartSelection(clientX:number,left:number,width:number,count:number){return Math.max(0,Math.min(count-1,Math.round((clientX-left)/Math.max(1,width)*(count-1))))}
export const chartNumber=(value:number|null,suffix='',digits=2)=>value===null?'—':value.toLocaleString('zh-TW',{maximumFractionDigits:digits})+suffix;
export function chartTicks(count:number){return [...new Set([0,Math.floor((count-1)/2),count-1])].filter(i=>i>=0);}

export function axisNumber(value:number){return Math.abs(value)>=10000?(value/10000).toLocaleString('zh-TW',{maximumFractionDigits:1})+'萬':value.toLocaleString('zh-TW',{maximumFractionDigits:1});}
