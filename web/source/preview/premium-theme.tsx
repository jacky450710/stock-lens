'use client';
import {retireBrowserCaches} from '../lib/browser-preferences';
import {createContext,useContext,useLayoutEffect,useState,type ReactNode} from 'react';
import {Sun,Moon} from 'lucide-react';
import {premiumChrome,premiumThemeKey,type PremiumTheme} from './premium-theme-policy';
const ThemeContext=createContext<{theme:PremiumTheme;toggle:()=>void}|null>(null);
export function PremiumThemeProvider({children}:{children:ReactNode}){
 const [theme,setTheme]=useState<PremiumTheme>('dark');
 function apply(next:PremiumTheme){
  const root=document.documentElement;
  root.dataset.theme=next;
  root.classList.toggle('dark',next==='dark');
  root.classList.toggle('light',next==='light');
  root.style.colorScheme=next;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',premiumChrome[next]);
  setTheme(next);
 }
 useLayoutEffect(()=>{
  retireBrowserCaches();
  // The head script already resolved preference and system mode before paint.
  apply(document.documentElement.dataset.theme==='light'?'light':'dark');
  const storage=(event:StorageEvent)=>{
   if(event.key===premiumThemeKey&&(event.newValue==='light'||event.newValue==='dark'))apply(event.newValue);
  };
  window.addEventListener('storage',storage);
  return()=>window.removeEventListener('storage',storage);
 },[]);
 const toggle=()=>{
  const next=document.documentElement.dataset.theme==='light'?'dark':'light';
  try{localStorage.setItem(premiumThemeKey,next)}catch{}
  apply(next);
 };
 // children retain their identity: theme changes do not remount or recompute stock analysis.
 return <ThemeContext.Provider value={{theme,toggle}}>{children}</ThemeContext.Provider>;
}
export function PremiumThemeToggle({className=''}:{className?:string}){
 const context=useContext(ThemeContext);if(!context)return null;
 const light=context.theme==='light',label=light?'切換夜間模式':'切換白天模式';
 return <button type="button" className={'premium-theme-toggle '+className} onClick={context.toggle} aria-label={label} title={label} aria-pressed={light} data-premium-theme-toggle=""><Sun className="theme-sun" size={21}/><Moon className="theme-moon" size={21}/><span className="sr-only">{label}</span></button>;
}
export function PremiumThemeHeader(){return <div className="premium-theme-header"><span>Stock Lens <b>Premium</b></span><PremiumThemeToggle/></div>}
