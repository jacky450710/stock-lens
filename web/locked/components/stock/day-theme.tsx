'use client';
import {useEffect,useState} from 'react';
import {taipeiTheme} from '@/lib/day-theme';
export function DayTheme(){
 const [theme,setTheme]=useState('');
 useEffect(()=>{if(document.documentElement.hasAttribute('data-premium-preview'))return;const update=()=>{const next=taipeiTheme();document.documentElement.dataset.theme=next;document.documentElement.style.colorScheme=next;document.querySelector('meta[name="theme-color"]')?.setAttribute('content',next==='dark'?'#101722':'#f4f7fc');setTheme(next)};update();const timer=setInterval(update,30000);document.addEventListener('visibilitychange',update);return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',update)}},[]);
 return <span className="theme-clock" title="台灣時間 06:00–18:00 白底；18:00–06:00 暗色">{theme==='dark'?'🌙 夜間':theme==='light'?'☀️ 日間':'◷ 自動'}<small>台灣時間自動切換</small></span>;
}
