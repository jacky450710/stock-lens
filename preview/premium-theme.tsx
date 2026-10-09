'use client';
import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {Sun,Moon} from 'lucide-react';
import {premiumThemeKey,resolvePremiumTheme,type PremiumTheme} from './premium-theme-policy';
const ThemeContext=createContext<{theme:PremiumTheme;toggle:()=>void}|null>(null);
export function PremiumThemeProvider({children}:{children:ReactNode}){
 const [theme,setTheme]=useState<PremiumTheme>('dark');
 useEffect(()=>{
  const media=typeof window.matchMedia==='function'?window.matchMedia('(prefers-color-scheme: light)'):null;
  const apply=(next:PremiumTheme)=>{document.documentElement.dataset.theme=next;document.documentElement.style.colorScheme=next;document.querySelector('meta[name="theme-color"]')?.setAttribute('content',next==='light'?'#F4F8FC':'#0B1729');setTheme(next)};
  const read=()=>{let saved=null;try{saved=localStorage.getItem(premiumThemeKey)}catch{}apply(resolvePremiumTheme(saved,media?.matches??null))};
  read();const storage=(event:StorageEvent)=>{if(event.key===premiumThemeKey)read()};
  media?.addEventListener('change',read);window.addEventListener('storage',storage);
  return()=>{media?.removeEventListener('change',read);window.removeEventListener('storage',storage)};
 },[]);
 const toggle=()=>{const next=document.documentElement.dataset.theme==='light'?'dark':'light';try{localStorage.setItem(premiumThemeKey,next)}catch{}document.documentElement.dataset.theme=next;document.documentElement.style.colorScheme=next;document.querySelector('meta[name="theme-color"]')?.setAttribute('content',next==='light'?'#F4F8FC':'#0B1729');setTheme(next)};
 // children retain their identity: theme changes do not remount or recompute stock analysis.
 return <ThemeContext.Provider value={{theme,toggle}}>{children}</ThemeContext.Provider>;
}
export function PremiumThemeToggle({className=''}:{className?:string}){
 const context=useContext(ThemeContext);if(!context)return null;
 const light=context.theme==='light',label=light?'切換夜間模式':'切換白天模式';
 return <button type="button" className={'premium-theme-toggle '+className} onClick={context.toggle} aria-label={label} title={label} aria-pressed={light} data-premium-theme-toggle=""><Sun className="theme-sun" size={21}/><Moon className="theme-moon" size={21}/><span className="sr-only">{label}</span></button>;
}
export function PremiumThemeHeader(){return <div className="premium-theme-header"><span>Stock Lens <b>Premium</b></span><PremiumThemeToggle/></div>}
