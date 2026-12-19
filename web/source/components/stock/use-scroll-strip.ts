'use client';
import {useEffect,useRef} from 'react';

/** Reveal the active tab without scrolling the document or a parent panel. */
export function useScrollStrip<T extends HTMLElement>(selection:string) {
  const ref=useRef<T>(null);
  useEffect(()=>{
    const strip=ref.current;
    if(!strip)return;
    function hint(){
      if(strip)strip.toggleAttribute('data-more-right',strip.scrollLeft+strip.clientWidth<strip.scrollWidth-1);
    }
    function reveal(){
      if(!strip)return;
      const active=strip.querySelector<HTMLElement>('[aria-selected="true"], [aria-pressed="true"]');
      if(active){
        const item=active.getBoundingClientRect(), bounds=strip.getBoundingClientRect();
        const inset=Math.min(32,Math.max(0,(bounds.width-item.width)/2));
        if(item.right>bounds.right-inset||item.left<bounds.left+inset){
          strip.scrollLeft+=(item.left+item.right-bounds.left-bounds.right)/2;
        }
      }
      hint();
    }
    reveal();
    strip.addEventListener('scroll',hint,{passive:true});
    const observer=typeof ResizeObserver==='function'?new ResizeObserver(reveal):null;
    observer?.observe(strip);
    for(const button of strip.querySelectorAll('button'))observer?.observe(button);
    return ()=>{strip.removeEventListener('scroll',hint);observer?.disconnect()};
  },[selection]);
  return ref;
}
