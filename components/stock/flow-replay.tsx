'use client';
import {useEffect,useMemo,useState} from 'react';
import {Slider} from '@/components/ui/slider';
import {WaterfallChart} from './waterfall-chart';
type Day={date:string;rows:any[]};
const amount=(n:number)=>`${n>0?'+':''}${(n/1000).toLocaleString('zh-TW',{maximumFractionDigits:1})}`;
export function FlowReplay({days,rows,date,onPick}:{days:Day[];rows:any[];date:string;onPick:(id:string)=>void}){
 const [view,setView]=useState('replay'),[index,setIndex]=useState(0),[playing,setPlaying]=useState(false),[speed,setSpeed]=useState(1),[cumulative,setCumulative]=useState(false),[kind,setKind]=useState('total');
 useEffect(()=>{if(!playing||days.length<2)return;const t=setInterval(()=>setIndex(i=>{if(i>=days.length-1){setPlaying(false);return i}return i+1}),2200/speed);return()=>clearInterval(t)},[playing,speed,days.length]);
 const frames=useMemo(()=>days.map((day,i)=>{const stocks=new Map<string,any>();for(const d of cumulative?days.slice(0,i+1):[day])for(const r of d.rows){const old=stocks.get(r.id)||{...r,foreign:0,trust:0,dealer:0,total:0};for(const key of ['foreign','trust','dealer','total'])old[key]+=r[key];stocks.set(r.id,old)}return{date:day.date,rows:[...stocks.values()]}}),[days,cumulative]);
 const sectorFrames=useMemo(()=>frames.map(day=>{const map=new Map<string,number>();for(const r of day.rows)map.set(r.industry,(map.get(r.industry)||0)+r[kind]);return map}),[frames,kind]);
 const sectors=useMemo(()=>{const peaks=new Map<string,number>();for(const f of sectorFrames)for(const [name,value] of f)peaks.set(name,Math.max(peaks.get(name)||0,Math.abs(value)));return [...peaks].sort((a,b)=>b[1]-a[1]).slice(0,8).map(([name])=>name)},[sectorFrames]);
 const scale=Math.max(1,...sectorFrames.flatMap(f=>sectors.map(s=>Math.abs(f.get(s)||0))));
 const current=frames[index],values=sectorFrames[index];
 const chartRows=current?.rows.map(r=>kind==='total'?r:{...r,foreign:kind==='foreign'?r.foreign:0,trust:kind==='trust'?r.trust:0,dealer:kind==='dealer'?r.dealer:0})||[];
 return <div className="replay-wrap"><div className="replay-heading"><b>一週法人輪動</b><span>月費功能試看 · 尚未啟用收費</span></div><div className="rank-tabs"><button aria-pressed={view==='replay'} onClick={()=>setView('replay')}>一週回放</button><button aria-pressed={view==='today'} onClick={()=>{setView('today');setPlaying(false)}}>最新單日</button></div>
 {view==='today'?<WaterfallChart rows={rows} date={date} onPick={onPick}/>:!current?<p role="status">目前尚未取得回放資料，請稍後重新整理。沒有資料的日期不會補成零。</p>:<>
 <div className="replay-options"><label>法人 <select value={kind} onChange={e=>setKind(e.target.value)}><option value="total">三大法人合計</option><option value="foreign">外資</option><option value="trust">投信</option><option value="dealer">自營商</option></select></label><label>水位 <select value={cumulative?'sum':'day'} onChange={e=>setCumulative(e.target.value==='sum')}><option value="day">逐日買賣超</option><option value="sum">期間累計買賣超</option></select></label><label>速度 <select value={speed} onChange={e=>setSpeed(Number(e.target.value))}><option value={0.5}>0.5 倍</option><option value={1}>1 倍</option><option value={2}>2 倍</option></select></label></div>
 <div className="replay-transport"><button disabled={days.length<2} onClick={()=>{if(index===days.length-1)setIndex(0);setPlaying(!playing)}}>{playing?'暫停':'▶ 播放'}</button><strong>{current.date}</strong><span>第 {index+1}／{days.length} 個資料日</span></div>
 <Slider aria-label="回放交易日" min={0} max={Math.max(1,days.length-1)} step={1} value={[index]} disabled={days.length<2} onValueChange={v=>{setPlaying(false);setIndex(v[0])}}/>
 <div className="replay-dates">{days.map((d,i)=><button key={d.date} aria-pressed={index===i} onClick={()=>{setIndex(i);setPlaying(false)}}>{d.date.slice(5)}</button>)}</div>
 <p className="replay-caption">{cumulative?`${days[0].date} 至 ${current.date} 累計`:`${current.date} 單日`} · 紅色買超／綠色賣超 · 單位：張</p>
 <div className="replay-levels">{sectors.map(name=>{const value=values?.get(name)||0;return <div className="replay-level" key={name}><span>{name}</span><div className="replay-track"><i style={{left:value<0?`${50-Math.abs(value)/scale*50}%`:'50%',width:`${Math.abs(value)/scale*50}%`,background:value>=0?'#d6364b':'#168348'}}/></div><b className={value>=0?'red':'green'}>{amount(value)}</b></div>})}</div>
 <p className="replay-caption">水位為族群法人淨買賣超張數，不是持有資金餘額。全段回放固定族群與比例尺；下方瀑布線條另依所選方向呈現。{days.length<5?`目前僅取得 ${days.length} 個資料日。`:''}涵蓋上市一般個股，排除 ETF／ETN；缺漏日期不代表休市，亦不補值。</p>
 <WaterfallChart rows={chartRows} date={current.date} onPick={onPick}/>
 </>}</div>
}
