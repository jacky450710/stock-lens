'use client';
import {useEffect,useState} from 'react';
import {StockHome} from '../components/stock/stock-home';
import {syntheticFetch,disclosure} from './synthetic-market';
export function ProbeApplication(){
 const [ready,setReady]=useState(false);
 useEffect(()=>{const original=window.fetch;window.fetch=syntheticFetch;setReady(true);return()=>{window.fetch=original;};},[]);
 return <><aside role="status" style={{position:'sticky',top:0,zIndex:100,padding:'10px 16px',background:'var(--mm-bg, #0b1729)',color:'var(--mm-text, #e6fff4)',borderBottom:'1px solid #4ea'}}><b>Locked V2 私人完整應用測試</b><br/>{disclosure}<br/><span>註冊、登入、額度、Admin、Writer 與同步均未啟用。</span></aside>{ready?<StockHome syntheticDemo/>:<p>正在載入完整分析介面…</p>}</>;
}
