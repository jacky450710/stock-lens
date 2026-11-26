import {deductions,marketStructure} from './market-structure';
import {detectPatterns} from './patterns';
import {tradePlan} from './trade-plan';
export type Bar={date:string,open:number,high:number,low:number,close:number,volume:number,turnoverValue?:number|null,volumeBasisPending?:boolean;volumeBasis?:'official'|'yahoo'};
export function analyze(b:Bar[],id='',timeframe:'day'|'week'|'month'='day',priceMode:'raw'|'adjusted'='raw'){
 if(!b.length)throw Error('沒有有效 K 線資料');
 const unit={day:'日',week:'週',month:'月'}[timeframe];
 const label=(v:any):any=>typeof v==='string'?v.replaceAll('日線',unit+'線').replaceAll('月線','MA20').replace(/(\d+) 日/g,'$1 '+unit):Array.isArray(v)?v.map(label):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,label(x)])):v;
 const c=b.map(x=>x.close), avg=(a:number[])=>a.reduce((s,v)=>s+v,0)/a.length;
 const ma=(n:number)=>c.map((_,i)=>i<n-1?null:avg(c.slice(i-n+1,i+1)));
 const ema=(a:number[],n:number)=>{let p=a[0];return a.map((v,i)=>p=i?v*2/(n+1)+p*(1-2/(n+1)):v)};
 const rsi=(period:number)=>{let gain=0,loss=0;return c.map((v,i)=>{if(!i)return null;const change=v-c[i-1],g=Math.max(change,0),l=Math.max(-change,0);if(i<=period){gain+=g;loss+=l;if(i<period)return null;gain/=period;loss/=period;}else{gain=(gain*(period-1)+g)/period;loss=(loss*(period-1)+l)/period;}return gain+loss===0?50:100*gain/(gain+loss);});};
 const rsi6=rsi(6),rsi12=rsi(12);
 const e12=ema(c,12),e26=ema(c,26),dif=c.map((_,i)=>e12[i]-e26[i]),dea=ema(dif,9),hist=dif.map((v,i)=>2*(v-dea[i]));let k=50,d=50;
 const kd=b.map((v,i)=>{const w=b.slice(Math.max(0,i-8),i+1),lo=Math.min(...w.map(x=>x.low)),hi=Math.max(...w.map(x=>x.high)),r=hi===lo?50:(v.close-lo)/(hi-lo)*100;k=k*2/3+r/3;d=d*2/3+k/3;return {k,d}});
 const m5=ma(5),m10=ma(10),m20=ma(20),m60=ma(60),n=b.length-1,last=b[n],prev=b[n-1]||last,support=Math.min(...b.slice(-20).map(x=>x.low)),resistance=Math.max(...b.slice(-20).map(x=>x.high));
 const up=last.close>(m20[n]??Infinity),aligned=(m5[n]??0)>(m20[n]??Infinity)&&(m20[n]??0)>(m60[n]??Infinity),volumeWindow=b.slice(-21),volumeBasisPending=volumeWindow.some(bar=>bar.volumeBasisPending===true)||new Set(volumeWindow.map(bar=>bar.volumeBasis).filter(Boolean)).size>1,vr=volumeBasisPending?null:b.length>1&&avg(b.slice(-21,-1).map(x=>x.volume))>0?last.volume/avg(b.slice(-21,-1).map(x=>x.volume)):0;
 const formations=detectPatterns(b);
 const body=Math.abs(last.close-last.open),range=last.high-last.low,lower=Math.min(last.open,last.close)-last.low,upper=last.high-Math.max(last.open,last.close);
 const candle=range===0?'無振幅':body/range<.1?'十字線':lower>body*2&&upper<body?'長下影線':upper>body*2&&lower<body?'長上影線':last.close>last.open?'紅 K':'黑 K';
 const score=[up,aligned,kd[n].k>kd[n].d,dif[n]>dea[n],vr!==null&&vr>1&&last.close>prev.close].filter(Boolean).length;
 return {timeframe,priceMode,modeLabel:(priceMode==='adjusted'?'還原':'一般')+unit+' K',priceDate:last.date,indicatorInputDate:last.date,deductions:{...deductions(b),unit},structure:label(marketStructure(b)),tradePlan:{...label(tradePlan(b,id)),timeframe,priceMode,modeLabel:(priceMode==='adjusted'?'還原':'一般')+unit+' K',priceDate:last.date,cacheKey:`trade-plan:${id}:${timeframe}:${priceMode}:${last.date}:technical-v3`},m5,m10,m20,m60,dif,dea,hist,kd,rsi6,rsi12,support,resistance,vr,volumeBasisPending,up,aligned,candle,score:volumeBasisPending?null:score,formations,w:formations.w,m:formations.m,change:last.close-prev.close,pct:(last.close/prev.close-1)*100,summary:`${up?'收盤站上 MA20，短線偏多':'收盤位於 MA20 下方，短線偏弱'}；${aligned?'均線呈多頭排列':'均線尚未呈完整多頭排列'}。${vr===null?'成交量口徑不同，暫不比較量比。':vr>1.5?'成交量明顯放大，留意價格是否延續。':'量能尚未明顯放大，等待量價確認。'}支撐 ${support.toFixed(2)}、壓力 ${resistance.toFixed(2)} 為近 20 ${unit}高低點，並非保證買賣價。`};
}
