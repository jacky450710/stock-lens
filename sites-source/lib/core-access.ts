'use client';
import {useEffect,useState} from 'react';
export type CoreMode='pending'|'unlocked'|'trial'|'member'|'admin';
const trialOrigin='https://stock-lens-trial-jacky.jacky450710.chatgpt.site';
export function useCoreMode(){
 const [mode,setMode]=useState<CoreMode>('pending');
 useEffect(()=>{
  if(new URLSearchParams(location.search).get('trialEmbed')!=='1'){setMode('unlocked');return}
  const receive=(event:MessageEvent)=>{
   if(event.origin!==trialOrigin||event.source!==window.parent||event.data?.type!=='stock-lens:member-context')return;
   if(['trial','member','admin'].includes(event.data.mode))setMode(event.data.mode);
  };
  window.addEventListener('message',receive);window.parent.postMessage({type:'stock-lens:core-ready'},trialOrigin);
  return()=>window.removeEventListener('message',receive);
 },[]);
 return mode;
}
