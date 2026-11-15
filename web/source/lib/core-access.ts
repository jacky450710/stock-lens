'use client';
import {useEffect,useState} from 'react';
export type CoreMode='pending'|'unlocked'|'trial'|'member'|'admin'|'unauthorized';
export function useCoreMode(){const [mode,setMode]=useState<CoreMode>('pending');useEffect(()=>{const load=()=>fetch('/api/mode',{cache:'no-store'}).then(r=>r.json()).then(j=>setMode(j.mode)).catch(()=>setMode('unauthorized'));load();window.addEventListener('stock-lens-auth',load);return()=>window.removeEventListener('stock-lens-auth',load)},[]);return mode}
