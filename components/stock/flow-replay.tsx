'use client';
import {formatInstitutionalShares} from '@/lib/institutional-units';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Popover,PopoverTrigger,PopoverContent} from '@/components/ui/popover';
import {Slider} from '@/components/ui/slider';
import {WaterfallChart} from './waterfall-chart';
type Day={date:string;rows:any[]};
const amount=(n:number)=>formatInstitutionalShares(n).replace(' 張','');
function SmoothLevel({value,scale,duration}:{value:number;scale:number;duration:number}){
 const displayed=useRef(value),[level,setLevel]=useState(value);
 useEffect(()=>{
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){displayed.current=value;setLevel(value);return}
  const from=displayed.current,start=performance.now();let frame=0;
  const step=(now:number)=>{const t=Math.min(1,(now-start)/duration),ease=t*t*(3-2*t);displayed.current=from+(value-from)*ease;setLevel(displayed.current);if(t<1)frame=requestAnimationFrame(step)};
  frame=requestAnimationFrame(step);return()=>cancelAnimationFrame(frame);
 },[value,duration]);
 return <div className="replay-track" aria-hidden="true"><i className="smooth-level" style={{left:level<0?`${50-Math.abs(level)/scale*50}%`:'50%',width:`${Math.abs(level)/scale*50}%`,background:level>=0?'#d6364b':'#168348'}}/></div>
}
export function FlowReplay({days,rows,date,onPick}:{days:Day[];rows:any[];date:string;onPick:(id:string)=>void}){
 const [view,setView]=useState('replay'),[index,setIndex]=useState(0),[playing,setPlaying]=useState(false),[speed,setSpeed]=useState(1),[cumulative,setCumulative]=useState(false),[kind,setKind]=useState('total'),[sectorCount,setSectorCount]=useState(16);
 useEffect(()=>{if(!playing||days.length<2)return;const t=setInterval(()=>setIndex(i=>{if(i>=days.length-1){setPlaying(false);return i}return i+1}),2200/speed);return()=>clearInterval(t)},[playing,speed,days.length]);
 const frames=useMemo(()=>days.map((day,i)=>{const stocks=new Map<string,any>();for(const d of cumulative?days.slice(0,i+1):[day])for(const r of d.rows){const old=stocks.get(r.id)||{...r,foreign:0,trust:0,dealer:0,total:0};for(const key of ['foreign','trust','dealer','total'])old[key]+=r[key];stocks.set(r.id,old)}return{date:day.date,rows:[...stocks.values()]}}),[days,cumulative]);
 const sectorFrames=useMemo(()=>frames.map(day=>{const map=new Map<string,number>();for(const r of day.rows)map.set(r.industry,(map.get(r.industry)||0)+r[kind]);return map}),[frames,kind]);
 const sectors=useMemo(()=>{const peaks=new Map<string,number>();for(const f of sectorFrames)for(const [name,value] of f)peaks.set(name,Math.max(peaks.get(name)||0,Math.abs(value)));return [...peaks].sort((a,b)=>b[1]-a[1]).slice(0,sectorCount).map(([name])=>name)},[sectorFrames,sectorCount]);
 const scale=Math.max(1,...sectorFrames.flatMap(f=>sectors.map(s=>Math.abs(f.get(s)||0))));
 const current=frames[index],values=sectorFrames[index];
 const chartRows=current?.rows.map(r=>kind==='total'?r:{...r,foreign:kind==='foreign'?r.foreign:0,trust:kind==='trust'?r.trust:0,dealer:kind==='dealer'?r.dealer:0})||[];
 return <div className="replay-wrap"><div className="replay-heading"><b>一週法人輪動</b><span>月費功能試看 · 尚未啟用收費</span></div><div className="rank-tabs"><button aria-pressed={view==='replay'} onClick={()=>setView('replay')}>一週回放</button><button aria-pressed={view==='today'} onClick={()=>{setView('today');setPlaying(false)}}>最新單日</button></div>
 {view==='today'?<WaterfallChart rows={rows} date={date} onPick={onPick}/>:!current?<p role="status">目前尚未取得回放資料，請稍後重新整理。沒有資料的日期不會補成零。</p>:<>
 <div className="replay-options"><label>法人 <select value={kind} onChange={e=>setKind(e.target.value)}><option value="total">三大法人合計</option><option value="foreign">外資</option><option value="trust">投信</option><option value="dealer">自營商</option></select></label><label>水位 <select value={cumulative?'sum':'day'} onChange={e=>setCumulative(e.target.value==='sum')}><option value="day">逐日買賣超</option><option value="sum">期間累計買賣超</option></select></label><label>族群數 <select value={sectorCount} onChange={e=>setSectorCount(Number(e.target.value))}><option value={16}>前 16 個</option><option value={24}>前 24 個</option><option value={999}>全部族群</option></select></label><label>速度 <select value={speed} onChange={e=>setSpeed(Number(e.target.value))}><option value={0.5}>0.5 倍</option><option value={1}>1 倍</option><option value={2}>2 倍</option></select></label></div>
 <div className="replay-transport"><button disabled={days.length<2} onClick={()=>{if(index===days.length-1)setIndex(0);setPlaying(!playing)}}>{playing?'暫停':'▶ 播放'}</button><strong>{current.date}</strong><span>第 {index+1}／{days.length} 個資料日</span></div>
 <Slider aria-label="回放交易日" min={0} max={Math.max(1,days.length-1)} step={1} value={[index]} disabled={days.length<2} onValueChange={v=>{setPlaying(false);setIndex(v[0])}}/>
 <div className="replay-dates">{days.map((d,i)=><button key={d.date} aria-pressed={index===i} onClick={()=>{setIndex(i);setPlaying(false)}}>{d.date.slice(5)}</button>)}</div>
 <p className="replay-caption">{cumulative?`${days[0].date} 至 ${current.date} 累計`:`${current.date} 單日`} · 紅色買超／綠色賣超 · 單位：張</p>
 <p className="replay-caption">點選族群名稱旁的 ＋ 查看代表股；目前顯示 {sectors.length} 個族群。</p>
 <div className="replay-levels">{sectors.map(name=>{const value=values?.get(name)||0, members=current.rows.filter(r=>r.industry===name).sort((a,b)=>Math.abs(b[kind])-Math.abs(a[kind]));return <div className="replay-level" key={name}><Popover onOpenChange={open=>{if(open)setPlaying(false)}}><PopoverTrigger asChild><button className="sector-inspect" aria-label={`查看${name}代表股`}>{name}<span aria-hidden="true">＋</span></button></PopoverTrigger><PopoverContent className="sector-popover" align="start" side="bottom" collisionPadding={12}><h3>{name}</h3><p>{current.date} · {cumulative?'期間累計':'單日'} · {{total:'三大法人',foreign:'外資',trust:'投信',dealer:'自營商'}[kind]}<br/>族群合計 <b className={value>=0?'red':'green'}>{amount(value)} 張</b></p><div className="sector-members">{members.slice(0,10).map(r=><button key={r.id} onClick={()=>onPick(r.id)}><span><b>{r.name}</b><small>{r.id}</small><small className="business-note">{r.business||'依公司官方產品資料分類'}</small></span><strong className={r[kind]>=0?'red':'green'}>{amount(r[kind])} 張</strong></button>)}</div>{members.filter(r=>r.themeSource).slice(0,3).map(r=><a className="theme-evidence" key={r.id} href={r.themeSource} target="_blank" rel="noreferrer">{r.name} 分類依據 ↗</a>)}<p>共 {members.length} 檔，依所選法人買賣超絕對張數列出前 10 檔。點個股可分析；依主要營業項目歸納；複合業務仍須參考營收結構。每股僅列一類避免重複計算。</p></PopoverContent></Popover><SmoothLevel value={value} scale={scale} duration={playing?1800/speed:850}/><b className={value>=0?'red':'green'}>{amount(value)}</b></div>})}</div>
 <p className="replay-caption">水位為族群法人淨買賣超張數，不是持有資金餘額。全段回放固定族群與比例尺；下方瀑布線條另依所選方向呈現。{days.length<5?`目前僅取得 ${days.length} 個資料日。`:''}最新單日涵蓋上市＋上櫃一般個股，排除 ETF／ETN；歷史回放若上櫃官方公開介面無日期快照則不補造數值。</p>
 <WaterfallChart rows={chartRows} date={current.date} onPick={onPick}/>
 </>}</div>
}
