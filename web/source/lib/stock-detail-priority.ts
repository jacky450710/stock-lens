'use client';
import {useSyncExternalStore} from 'react';
let symbol='';const listeners=new Set<()=>void>(),background=new Set<AbortController>();
export const detailPrioritySymbol=()=>symbol;
/** Synchronous pre-emption happens before a detail request enters the browser queue. */
export function setDetailPriority(next:string){symbol=next;if(next)for(const task of background)task.abort();for(const notify of listeners)notify();}
export function backgroundController(){const controller=new AbortController();background.add(controller);controller.signal.addEventListener('abort',()=>background.delete(controller),{once:true});if(symbol)controller.abort();return controller;}
export function useDetailPriority(){return useSyncExternalStore(notify=>{listeners.add(notify);return()=>{listeners.delete(notify);};},detailPrioritySymbol,()=> '');}
