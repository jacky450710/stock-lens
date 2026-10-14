'use client';
import {useEffect,useState} from 'react';
export function AdminDataStatus(){
 const [data,setData]=useState<any>(null),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 async function read(){const r=await fetch('/api/admin/data-update',{cache:'no-store'});if(r.ok)setData(await r.json());}
 useEffect(()=>{void read();const timer=setInterval(()=>{if(!document.hidden)void read()},15_000);return()=>clearInterval(timer)},[]);
 async function retry(){setBusy(true);try{const r=await fetch('/api/admin/data-update',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}),j=await r.json();setNotice(r.ok?'背景工作已啟動；既有工作會共用進度。':j.error||'無法啟動更新');}catch{setNotice('連線暫時無法完成，保留原資料。')}finally{setBusy(false)}}
 return <details className="member-card"><summary>資料更新狀態</summary><button type="button" disabled={busy} onClick={retry}>重試下一個更新批次</button>{notice&&<p role="status">{notice}</p>}{data?.states?.map((s:any)=><div className="admin-audit" key={s.dataset}><b>{s.dataset}</b><span>有效日期 {s.effectiveTradeDate||'待確認'} · {s.status}</span><span>階段 {s.stage||'—'} · 待處理 {s.pendingBatches??'—'} 批</span><span>進度 {s.processedItems??'—'} / {s.totalItems??'—'} · 批次 {s.batchId||s.cursor||'—'}</span><span>最近成功 {s.lastSuccessAt?new Date(s.lastSuccessAt).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'}):'待確認'}</span>{s.lastError&&<p>{String(s.lastError).replace(/https?:\/\/\S+/g,'[來源]').slice(0,180)}</p>}</div>)}</details>;
}
