'use client';
import {useEffect,useRef,useState} from 'react';
import {WriterDiagnosticsView} from './writer-diagnostics-view';
export function AdminDataStatus(){
 const [data,setData]=useState<any>(null),[result,setResult]=useState<any>(null),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[attempted,setAttempted]=useState(false);
 const inFlight=useRef(false);
 async function read(){if(inFlight.current)return;inFlight.current=true;setBusy(true);try{const r=await fetch('/api/admin/writer-diagnostics',{cache:'no-store'}),j=await r.json();if(!r.ok)throw Error(j.error||'診斷讀取失敗');setData(j);if(j.lastAttempt)setResult(j.lastAttempt);}catch(e:any){setNotice(e.message||'連線暫時無法完成');}finally{inFlight.current=false;setBusy(false)}}
 useEffect(()=>{void read();},[]);
 async function run(){
  if(inFlight.current||attempted||!data?.safety?.ready)return;
  inFlight.current=true;setBusy(true);setAttempted(true);setNotice('正在執行一次性 5 筆驗收，請勿重複送出。');
  try{const r=await fetch('/api/admin/writer-diagnostics',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idempotencyKey:crypto.randomUUID()})}),j=await r.json();if(!r.ok)throw Error(j.error||'驗收未完成');setResult(j);setNotice(j.status==='complete'?'5 筆暫存寫入、讀回與清理完成；尚未驗證可信資料發布或 Locked 同步。':'驗收已停止，請查看結果；系統不會自動重試。');}
  catch{setResult({status:'blocked',reasons:['RESPONSE_NOT_VERIFIED'],automaticRetry:false});setNotice('未取得可驗證回覆，已停止。請先唯讀重新讀取診斷，不要重送工作。');}
  finally{inFlight.current=false;setBusy(false);}
 }
 async function copy(){try{await navigator.clipboard.writeText(JSON.stringify({diagnostics:data,result},null,2));setNotice('驗收結果已複製。');}catch{setNotice('請展開「可複製的驗收結果」，長按選取複製。');}}
 return <WriterDiagnosticsView data={data} result={result} busy={busy} attempted={attempted} notice={notice} onRead={read} onRun={run} onCopy={copy}/>;
}
