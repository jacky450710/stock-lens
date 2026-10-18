import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {CdpHourSummaryCard} from '../components/stock/cdp-hour-summary';
import {summarizeCdpHour} from '../lib/cdp-hour-summary';
import {cdpHourFixture,PREVIEW_AS_OF} from './cdp-hour-fixtures';
const choices=['強多共振','偏多觀察','偏空觀察','訊號矛盾','資料不可用','日期不同','最近有效快取'];
function Preview(){
 const [choice,setChoice]=useState(0),[light,setLight]=useState(false);
 const {reference,snapshot}=cdpHourFixture(choice===2||choice===3?'down':'up');
 const input=choice===4?null:choice===5?{...snapshot,dataDate:snapshot.dataDate}:choice===6?{...snapshot,stale:true}:snapshot;
 if(choice===5)reference.applicableTradeDate='2026-10-17';
 const m=summarizeCdpHour(reference,input,choice===0?105:choice===2?98:102,new Date(PREVIEW_AS_OF));
 return <main className="preview-shell"><h1>CDP × 60分K 共振區 V1</h1><p className="preview-note">本地合成測試資料 · 非正式行情 · 不取數、不上傳、不使用金鑰。</p><nav className="preview-controls" aria-label="預覽情境">{choices.map((s,i)=><button key={s} aria-pressed={choice===i} onClick={()=>setChoice(i)}>{s}</button>)}<button onClick={()=>{document.documentElement.dataset.theme=light?'dark':'light';setLight(v=>!v);}}>{light?'切換夜間':'切換白天'}</button></nav><CdpHourSummaryCard model={m}/><p className="preview-note">正式頁面位置：個股 → 決策 → F1 闖 CDP；本預覽只展示新增區塊，不連接正式網站。</p></main>;
}
createRoot(document.getElementById('root')!).render(<Preview/>);
