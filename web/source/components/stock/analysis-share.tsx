'use client';

import {useState} from 'react';
import {Download,Share2} from 'lucide-react';

function wrap(ctx:CanvasRenderingContext2D,text:string,x:number,y:number,width:number,line=54,max=4){
 let row='',n=0;
 for(const c of text){
  if(ctx.measureText(row+c).width>width){ctx.fillText(row,x,y+n*line);row=c;n++;if(n>=max-1)break}
  else row+=c;
 }
 if(row&&n<max)ctx.fillText(row,x,y+n*line);
}

export function AnalysisShare({data}:{data:any}){
 const [busy,setBusy]=useState(false);
 if(!data)return null;
 async function make(){
  setBusy(true);
  try{
   const c=document.createElement('canvas');c.width=1080;c.height=1350;
   const x=c.getContext('2d')!;
   const g=x.createLinearGradient(0,0,1080,1350);g.addColorStop(0,'#111b18');g.addColorStop(.55,'#16221f');g.addColorStop(1,'#201d18');x.fillStyle=g;x.fillRect(0,0,1080,1350);
   x.fillStyle='#65d6ad';x.font='700 34px Arial, sans-serif';x.fillText('股析 STOCK LENS',70,85);
   x.fillStyle='#f5c451';x.font='24px Arial, sans-serif';x.fillText('By Jacky',420,85);
   x.fillStyle='#ffffff';x.font='700 60px Arial, sans-serif';x.fillText(`${data.name}  ${data.id}`,70,190);
   const last=data.bars.at(-1),a=data.analysis;
   x.fillStyle=a.change>=0?'#ff765f':'#59d3a1';x.font='700 78px Arial, sans-serif';x.fillText(`${last.close.toFixed(2)}  ${a.pct>=0?'+':''}${a.pct.toFixed(2)}%`,70,290);
   x.fillStyle='#8fa9a0';x.font='26px Arial, sans-serif';x.fillText(`行情日期 ${last.date}｜${data.industry||'台股'}`,70,340);
   const cards=[['技術結論',a.summary||'—'],['籌碼觀察',data.flowAnalysis?.advice||data.flowAnalysis?.summary||'資料不足，請搭配價格與量能判讀。'],['進出參考',`支撐 ${a.support?.toFixed?.(2)??'—'}｜壓力 ${a.resistance?.toFixed?.(2)??'—'}｜風報比依頁面交易計畫為準`]];
   let top=405;
   for(const [title,body] of cards){x.fillStyle='#24332e';x.beginPath();x.roundRect(55,top,970,230,28);x.fill();x.fillStyle='#65d6ad';x.font='700 30px Arial, sans-serif';x.fillText(title,88,top+55);x.fillStyle='#eef5f2';x.font='30px Arial, sans-serif';wrap(x,String(body),88,top+110,880,44,3);top+=255}
   x.fillStyle='#f5c451';x.font='700 28px Arial, sans-serif';x.fillText('資料研究參考，不保證投資報酬',70,1260);
   x.fillStyle='#8fa9a0';x.font='22px Arial, sans-serif';x.fillText(`產生時間 ${new Date().toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})}`,70,1305);
   const blob=await new Promise<Blob>((ok,fail)=>c.toBlob(v=>v?ok(v):fail(Error('圖片產生失敗')),'image/png'));
   const file=new File([blob],`stock-lens-${data.id}-${last.date}.png`,{type:'image/png'});
   if(navigator.share&&navigator.canShare?.({files:[file]}))await navigator.share({title:`${data.name} ${data.id} 分析`,files:[file]});
   else{const u=URL.createObjectURL(blob),link=document.createElement('a');link.href=u;link.download=file.name;link.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
  }finally{setBusy(false)}
 }
 return <div className="share-action"><button className="share-analysis" onClick={make} disabled={busy}>{busy?<Download/>:<Share2/>}{busy?'產生中…':'截圖／轉傳'}</button></div>;
}
