'use client';
import {DailyNewsBriefing} from './news-briefing';
import {withRequestTimeout} from '@/lib/request-timeout';
import {IndexMarket,homeOfficialForeign,listedIndexQuote,useHomeIndexData} from './index-market';
import {PremarketBrief} from './premarket-brief';
import {useCallback,useEffect,useMemo,useState,type ReactNode} from 'react';
import {ArrowRight} from 'lucide-react';
import {InstitutionalSignals} from './institutional-signals';
import {StockSearch} from './stock-search';
import {TodaySectorDrawer} from './today-sector-drawer';
import {SectorRotationPlayback} from './sector-rotation-playback';
import {marketBreadth,foreignHistory,rankedSectors,distinctSectorLeaders,unusualStocks,type TodaySnapshot,type TodayStock} from '@/lib/today-dashboard-model';
import './today-dashboard.css';
import {dashboardBaseline,dashboardNotes,dashboardPriceDates} from '@/lib/today-settlement';
import {retainedDashboard,retainDashboard} from '@/lib/today-retained-cache';
import {useShardProgress,coreMarketReady,useNasAnalytics,refreshNasAnalytics} from '@/lib/nas-analytics-client';
import {marketSentiment,type ForeignReading,type IndexReading,type TodayMarketSummary} from '@/lib/today-market-summary';
import {homeAnomalyFlows} from '@/lib/nas-analytics';
import {dashboardMarketSeed} from '@/lib/today-market-seed';
import {aggregateDashboardSectors} from '@/lib/today-sector-aggregation';
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const money=(n:number|null)=>finite(n)?`${n>0?'+':''}${(n/1e8).toFixed(2)}億`:'續讀中';
const EMPTY:TodaySnapshot={generationId:'pending',date:'',generatedAt:'',quotes:[],sectors:[],calendar:[],masterCount:0,shardCount:0};
const signed=(n:number|null)=>finite(n)?`${n>0?'+':''}${n.toFixed(2)}%`:'續讀中';
const indexNumber=new Intl.NumberFormat('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2});
const signedIndexPoints=new Intl.NumberFormat('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2,signDisplay:'exceptZero'});
type MarketNumbers=Pick<ReturnType<typeof listedIndexQuote>,'close'|'date'|'change'|'pct'>;
export function TodayMarketNumbers({index,foreign,quoteDate,loadingIndex=false}:{
 index:MarketNumbers;foreign:ForeignReading|null;quoteDate:string;loadingIndex?:boolean;
}){
 const change=[finite(index.change)?signedIndexPoints.format(index.change):'',
  finite(index.pct)?finite(index.change)?`(${signed(index.pct)})`:signed(index.pct):''].filter(Boolean).join(' ');
 const direction=(n:number|null)=>!finite(n)||n===0?'':n>0?'td-up':'td-down';
 return <>
  <strong className="td-headline">{finite(index.close)?indexNumber.format(index.close):loadingIndex?'指數讀取中':'指數資料待更新'}</strong>
  <small>大盤{index.date?` · ${index.date.slice(5).replace('-','/')}`:''}</small>
  {change&&<div className={`td-index-change ${direction(index.change??index.pct)}`}>{change}</div>}
  <p className="td-foreign-value">{!foreign?'外資（上市官方）':foreign.scope==='外資（含外資自營商）'?foreign.scope:'外資（不含外資自營商）'}{foreign&&quoteDate&&foreign.date!==quoteDate&&` · ${foreign.date.slice(5).replace('-','/')}`} <b className={direction(foreign?.amount??null)}>{foreign?money(foreign.amount):'—'}</b></p>
 </>;
}
export function TodaySentiment({breadth,fear}:{breadth:ReturnType<typeof marketBreadth>;fear:number|null}){
 const {up,down,known}=breadth;
 const falling=down>up;
 const mood=fear===null?'讀取中':fear<35?'樂觀':fear>=75?'恐慌':fear>65?'偏恐慌':'觀望';
 const tone=fear===null?'pending':fear<35?'optimistic':fear>65?'fearful':'neutral';
 return <div className="td-market-secondary">
  <div className="td-sentiment" data-tone={tone}>
   <div><b>今日情緒</b><strong>{fear} <span>{mood}</span></strong></div>
   <div className="td-sentiment-track">{fear!==null&&<i style={{left:fear+'%'}}/>}</div>
   <div className="td-timeline-labels"><span>樂觀</span><span>恐慌</span></div>
   <small className="reading-key">下跌家數越多、指數跌幅越大，恐慌分數越高。</small>
  </div>
  <p className="td-breadth">{!known?'漲跌家數讀取中':<>
   {up===down?(up?'漲跌家數相同':'全數平盤'):<>約 <b>{((falling?down:up)/known*10).toFixed(1)} 成</b>{falling?'下跌':'上漲'}</>}
   <br/><span>上漲 {up.toLocaleString()} · 下跌 {down.toLocaleString()} 家</span>
  </>}</p>
 </div>;
}

export function dashboardSyncState(coreReady:boolean,loading:boolean,loadingIndex:boolean){
 const synced=coreReady&&!loadingIndex;
 return {synced,syncing:!synced&&(loading||loadingIndex)};
}

function DashboardSync({syncing,synced,reload,lastSynced,total,loaded:published}:{
 syncing:boolean;synced:boolean;reload:()=>void;lastSynced:Date|null;total:number;loaded:number;
}){
 const count=useShardProgress();
 const loaded=syncing&&total?Math.max(published,Math.min(count,total)):published;
 const syncLabel=syncing?(total?`同步中 · ${loaded}/${total} 分片`:'正在同步今日資料'):synced?'今日資料已同步':'部分資料待更新';
 const progress=total>0?Math.floor(100*Math.min(loaded,total)/total):null;
 const progressText=syncing?(progress===null?'讀取中':progress+'%'):synced?'已同步':'待同步';
 const syncTime=lastSynced?.toLocaleTimeString('zh-TW',{timeZone:'Asia/Taipei',hour12:false});
 const syncHint=[syncLabel,syncTime&&`上次同步 ${syncTime}（台北）`,!syncing&&'點擊重新整理'].filter(Boolean).join(' · ');
 return <span className="td-sync-control">
      <button type="button" className="td-sync-pill" data-state={syncing?'busy':synced?'done':'partial'}
       aria-disabled={syncing} onClick={()=>{if(!syncing)reload();}} aria-label={[syncHint,syncing&&progressText].filter(Boolean).join(' · ')}>
       <span className="td-sync-mark" aria-hidden="true">{syncing?<><i/><i/><i/></>:<i/>}</span>
       {progressText}
      </button>
      <span className="td-sync-tip" aria-hidden="true">{syncHint}</span>
     </span>;
}
export function TodayDashboard({onAnalyze,onRanking,marketSnapshot,sourceNotice,watch}:{watch:string[];sourceNotice?:ReactNode;onAnalyze:(symbol:string)=>void;onRanking:()=>void;marketSnapshot?:unknown}){
 const [cached,setCached]=useState<{snapshot:TodaySnapshot;stocks:TodayStock[]}|null>(null);
 const analytics=useNasAnalytics(),{snapshot,stocks,loading,loaded,total,error:failure}=analytics;
 const [period,setPeriod]=useState<1|5>(1),[replay,setReplay]=useState(false),[sector,setSector]=useState(''),[drawer,setDrawer]=useState('');
 useEffect(()=>{let active=true;void retainedDashboard(localStorage).then(saved=>{if(active&&saved)setCached(saved);}).catch(()=>{});return()=>{active=false;};},[]);

 const [marketSummary,setMarketSummary]=useState<TodayMarketSummary|null>(null),[summaryRefresh,setSummaryRefresh]=useState(0);
 const [summaryChecked,setSummaryChecked]=useState('');
 const {chips,chipChecked,tape,tapeChecked}=useHomeIndexData(summaryRefresh);
 const marketSeed=useMemo(()=>dashboardMarketSeed(marketSnapshot),[marketSnapshot]);
 const [r2Market,setR2Market]=useState<{snapshot:TodaySnapshot;index:IndexReading|null}|null>(null);
 const [marketChecked,setMarketChecked]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();
  void withRequestTimeout(8500,signal=>fetch('/api/today-dashboard?screen=market'+(summaryRefresh?'&refresh=1':''),{cache:'no-store',signal}).then(async response=>{
   if(!response.ok)throw Error('MARKET_UNAVAILABLE');
   const value=await response.json();
   const snapshot=value?.snapshot as TodaySnapshot|undefined;
   if(typeof snapshot?.date!=='string'||!Array.isArray(snapshot.quotes))throw Error('MARKET_EMPTY');
   const quotes=snapshot.quotes.filter(quote=>quote?.symbol&&typeof quote.date==='string');
   if(!quotes.length)throw Error('MARKET_EMPTY');
   const next={index:value.index??null,snapshot:{...snapshot,quotes,
    calendar:Array.isArray(snapshot.calendar)?snapshot.calendar:[],
    sectors:Array.isArray(snapshot.sectors)?snapshot.sectors:[]}};
   if(!controller.signal.aborted)setR2Market(previous=>previous&&previous.snapshot.date>snapshot.date?previous:next);
  }),controller.signal).catch(()=>{}).finally(()=>{if(!controller.signal.aborted)setMarketChecked(true);});
  return ()=>controller.abort();
 },[summaryRefresh]);
 const useRetained=!!cached&&(loading||!!failure)&&(!stocks.length||loaded<total);
 // A failed institutional read can retain its own generation without replacing newer quotes.
 const source=useMemo(()=>[r2Market?.snapshot,snapshot,marketSeed,cached?.snapshot]
  .filter((value):value is TodaySnapshot=>Array.isArray(value?.quotes)&&!!value.quotes.length)
  .sort((a,b)=>(b.quoteDate||b.date).localeCompare(a.quoteDate||a.date)||(b.generatedAt||'').localeCompare(a.generatedAt||''))[0]||EMPTY,[r2Market,snapshot,marketSeed,cached]);
 const flowSource=(useRetained?cached?.snapshot:snapshot)||cached?.snapshot||source;
 const facts=cached&&flowSource===cached.snapshot?cached.stocks:flowSource===snapshot?stocks:[];
 const marketDate=useMemo(()=>source.quotes.reduce((day,q)=>q.close!==null&&q.date>day?q.date:day,'')||source.quoteDate||source.date,[source]);
 const indexDate=useMemo(()=>source.quotes.reduce((day,q)=>q.market==='TWSE'&&q.close!==null&&q.date>day?q.date:day,'')||marketDate,[source,marketDate]);
 const enriched=useMemo(()=>{
  const base=dashboardBaseline(flowSource,facts);
  return {...flowSource,date:base.date,calendar:(Array.isArray(flowSource.calendar)?flowSource.calendar:[]).filter(d=>d<=base.date),sectors:flowSource.serverCalculated&&Array.isArray(flowSource.sectors)?flowSource.sectors:aggregateDashboardSectors(flowSource,facts)};
 },[flowSource,facts]);
 const baseline=useMemo(()=>dashboardBaseline(flowSource,facts),[flowSource,facts]);
 const quoteIndex=r2Market?.index,summaryIndex=marketSummary?.index;
 const officialIndex=quoteIndex&&(!summaryIndex||quoteIndex.date>=summaryIndex.date)?quoteIndex:summaryIndex??null;
 const listed=useMemo(()=>listedIndexQuote(source,officialIndex,chips,tape),[source,officialIndex,chips,tape]);
 const officialForeign=homeOfficialForeign(chips,marketSummary?.foreign);
 const breadth=useMemo(()=>marketBreadth(source.quotes.filter(q=>q.date===marketDate)),[source,marketDate]),history=useMemo(()=>enriched?foreignHistory(enriched,facts):[],[enriched,facts]),sectors=useMemo(()=>enriched?rankedSectors(enriched,facts,period):[],[enriched,facts,period]),abnormal=useMemo(()=>{const records=(Array.isArray(analytics.anomalies?.records)?analytics.anomalies.records:[]).filter(r=>r?.institution==='total');if(records.length&&enriched.generationId===analytics.anomalies?.generationId)return records.flatMap(r=>{const q=enriched.quotes.find(q=>q.symbol===r.symbol&&q.market===r.market);return q&&r.amount!==null?[{...q,amount:r.amount,netShares:r.netBuySell}]:[];}).sort((a,b)=>b.amount-a.amount);return enriched?unusualStocks(enriched,facts):[];},[enriched,facts,analytics.anomalies,source]),notes=useMemo(()=>enriched?dashboardNotes(enriched):[],[enriched]),buyers=distinctSectorLeaders([...sectors].filter(s=>s.amount!==null&&s.amount>0).sort((a,b)=>b.amount!-a.amount!)),sellers=distinctSectorLeaders([...sectors].filter(s=>s.amount!==null&&s.amount<0).sort((a,b)=>a.amount!-b.amount!)),latestForeign=history.at(-1),fear=marketSentiment(breadth.up,breadth.down,listed.pct),maxForeign=Math.max(1,...history.map(h=>Math.abs(h.amount||0)));
 const homeBuy=useMemo(()=>enriched?homeAnomalyFlows(enriched,analytics.anomalies?.generationId===enriched.generationId?analytics.anomalies.records:[],'buy'):[],[enriched,analytics.anomalies]),homeSell=useMemo(()=>enriched?homeAnomalyFlows(enriched,analytics.anomalies?.generationId===enriched.generationId?analytics.anomalies.records:[],'sell'):[],[enriched,analytics.anomalies]);
 useEffect(()=>{if(loading||failure||loaded!==total||!snapshot||!baseline?.covered||snapshot.settlementVerified!==true)return;const members=new Set(aggregateDashboardSectors(snapshot,stocks).flatMap(s=>s.members.map(m=>m.symbol)));void retainDashboard(localStorage,snapshot,stocks,members).catch(()=>{});},[loading,failure,loaded,total,snapshot,stocks,baseline]);


 const needsMarketSummary=listed.date!==indexDate||listed.close===null||listed.pct===null||officialForeign?.date!==indexDate||officialForeign?.scope!=='外資（含外資自營商）';
 const summaryKey=`${indexDate}:${summaryRefresh}`;
 const validIndexDate=/^\d{4}-\d{2}-\d{2}$/.test(indexDate);
 useEffect(()=>{
  if(!marketChecked||!chipChecked||!needsMarketSummary||!validIndexDate)return;
  const controller=new AbortController(),query=new URLSearchParams({date:indexDate});
  if(summaryRefresh)query.set('refresh','1');
  void withRequestTimeout(12000,signal=>fetch('/api/today-market-summary?'+query,{cache:'no-store',signal})
   .then(async response=>{
    if(!response.ok)throw Error('MARKET_SUMMARY_UNAVAILABLE');
    const value=await response.json() as TodayMarketSummary;
    if(value&&!controller.signal.aborted)setMarketSummary(previous=>({...value,
     index:value.index&&(!previous?.index||value.index.date>=previous.index.date)?value.index:previous?.index??null,
     foreign:value.foreign&&(!previous?.foreign||value.foreign.date>=previous.foreign.date)?value.foreign:previous?.foreign??null}));
   }),controller.signal).catch(()=>{}).finally(()=>{if(!controller.signal.aborted)setSummaryChecked(summaryKey);});
  return ()=>controller.abort();
 },[indexDate,summaryRefresh,marketChecked,chipChecked,needsMarketSummary,summaryKey,validIndexDate]);
 const [premarket,setPremarket]=useState<any|null>(null);
 const updatePremarket=useCallback((value:any)=>setPremarket((old:any)=>
  !old||Date.parse(value.generatedAt)>=Date.parse(old.generatedAt)?value:old),[]);
 useEffect(()=>{const controller=new AbortController();void withRequestTimeout(12000,signal=>fetch('/api/today-dashboard?screen=premarket'+(summaryRefresh?'&refresh=1':''),{cache:'no-store',signal}).then(async response=>{if(response.ok){const value=await response.json();if(!controller.signal.aborted&&value?.report)updatePremarket(value.report);}}),controller.signal).catch(()=>{});return()=>controller.abort();},[summaryRefresh,updatePremarket]);
 function reload(){setMarketChecked(false);setSummaryRefresh(n=>n+1);void refreshNasAnalytics(Boolean(!synced&&(failure||loaded<total)));}
 const coreSynced=coreMarketReady(analytics,r2Market?.snapshot);
 const loadingIndex=!finite(listed.close)&&(!marketChecked||!chipChecked||!tapeChecked||validIndexDate&&needsMarketSummary&&summaryChecked!==summaryKey);
 const {synced,syncing}=dashboardSyncState(coreSynced&&marketChecked&&chipChecked,loading||!marketChecked||!chipChecked,loadingIndex);
 const [lastSynced,setLastSynced]=useState<Date|null>(null);
 useEffect(()=>{if(synced)setLastSynced(new Date());},[synced,snapshot?.generationId]);
 function openSector(name:string){setDrawer(name);}
 function sectorSearch(query:string){const q=query.trim().toLowerCase();if(!q)return false;const match=enriched?.sectors.find(s=>s.name.toLowerCase().includes(q));if(!match)return false;openSector(match.name);return true;}
 return <div className="today-dashboard">
  {!coreSynced&&sourceNotice}
  <div className="td-heading"><div className="td-date-line">{marketDate&&<span>{enriched.date===marketDate?'資料日':'行情日'} <b>{marketDate}</b></span>}{enriched.date&&enriched.date!==marketDate&&<span>法人日 <b>{enriched.date}</b></span>}</div></div>
  <StockSearch compact quotes={source.quotes} busy={false} onSearch={onAnalyze} onSectorSearch={sectorSearch} placeholder="個股、ETF 代號 / 板塊名稱"/>
  <div className="td-progress" role="status">{source.generatedAt?`${source===marketSeed?'行情':'R2'} 更新 ${new Date(source.generatedAt).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false})}`:marketDate?'行情資料日 '+marketDate:loading?'正在讀取行情':'尚未取得行情'}</div>
  <>
   <section className="td-card td-market-card">
    <div className="td-card-heading"><h2>今日市場 <small>{marketDate.slice(5).replace('-','/')}</small></h2><DashboardSync syncing={syncing} synced={synced} reload={reload} lastSynced={lastSynced} total={loadingIndex?0:total} loaded={loaded}/></div>
    <div className="td-market-layout">
     <div className="td-market-primary">
      <TodayMarketNumbers index={listed} foreign={officialForeign} quoteDate={indexDate}
       loadingIndex={loadingIndex}/>
      <svg className="td-foreign-spark" viewBox="0 0 200 56" role="img" aria-label="近十日外資淨額估算"><line x1="0" x2="200" y1="28" y2="28" stroke="currentColor" opacity=".15"/>{history.map((h,i)=>h.amount===null?<text key={h.date} x={i*20+4} y="32" fill="currentColor" fontSize="8">—</text>:<rect key={h.date} x={i*20+3} y={h.amount>=0?28-Math.abs(h.amount)/maxForeign*24:28} width="12" height={Math.max(1,Math.abs(h.amount)/maxForeign*24)} rx="1" fill={h.amount>=0?'#eb754c':'#248c74'}/>)}</svg><div className="td-timeline-labels"><span>近 10 日</span><span>今日</span></div>
     </div>
     <TodaySentiment breadth={breadth} fear={fear}/>
    </div>
    <PremarketBrief report={premarket} onChange={updatePremarket} chips={chips} foreign={officialForeign}/>
    <IndexMarket foreign={officialForeign} snapshot={source} listed={listed} chips={chips} refresh={summaryRefresh}/>
    <div className="td-notes"><h3>盤後重點 <small>數據摘要</small></h3>{notes.length?notes.slice(0,3).map((note,i)=><p key={i}><span>{note.tag}</span><b>{note.text.split(/([+−-]\d[\d,]*(?:\.\d+)?億)/g).map((part,j)=><span key={j} className={/^[+]/.test(part)?'td-up':/^[−-]\d/.test(part)?'td-down':undefined}>{part}</span>)}</b></p>):<p className="td-note">已保留最近盤後紀錄；板塊摘要將隨來源完成核對後更新。</p>}</div>
    <details className="td-method"><summary>資料覆蓋與計算口徑</summary><p>行情日期 {source?dashboardPriceDates(source):''}；法人基準 {enriched?.date}。{baseline?.complete?'個股覆蓋完整。':'部分個股仍待補齊，不將缺漏填零。'}大盤為 {listed.source||'TAIEX 來源讀取中'}。情緒＝70% 下跌家數佔比＋30% 大盤漲跌動能（−2.5% 對應動能恐慌 100）；指數不可用時僅計漲跌家數。{officialForeign?`外資採 ${officialForeign.source} ${officialForeign.scope}。`:''}近 10 日長條圖為上市＋上櫃個股淨股數 × 最新收盤價估算。當日外資涵蓋 {latestForeign&&snapshot?.masterCount?<>{latestForeign.count} / {snapshot.masterCount} 檔（全市場普通股）</>:'讀取中…'}。缺日不填零。</p><p>{(['TWSE','TPEx'] as const).map(m=>`${m==='TWSE'?'上市':'上櫃'} ${[...new Set(source!.quotes.filter(q=>q.market===m).map(q=>q.date))].join('、')}`).join(' ｜ ')}</p></details>
   </section>
   <DailyNewsBriefing watch={watch} onPick={onAnalyze}/>
   <section className="td-card td-flows-card"><div className="td-card-heading"><h2>錢流去哪</h2><div className="td-segments">{([1,5] as const).map(n=><button key={n} aria-pressed={period===n} onClick={()=>setPeriod(n)}>{n===1?'今日':'近 5 日'}</button>)}</div></div>
    {([[buyers,'法人買最多',true],[sellers,'法人賣最多',false]] as const).map(([rows,title,positive])=><div className="td-money-group" key={title}><h3><i className={positive?'td-dot td-dot-up':'td-dot td-dot-down'}/>{title}</h3>{rows.length?rows.map(row=><button className="td-sector-row" key={row.name} onClick={()=>openSector(row.name)}><div><b>{row.name}</b><strong className={positive?'td-up':'td-down'}>{money(row.amount)}</strong></div><i className="td-money-track"><i style={{width:`${Math.abs(row.amount!)/Math.max(1,...rows.map(s=>Math.abs(s.amount!)))*100}%`,background:positive?'var(--td-up)':'var(--td-down)'}}/></i><p>{row.observed?`${positive?row.buying:row.selling}/${Math.max(row.members.length,...row.daily.map(d=>d.total))} 檔在${positive?'買':'賣'}`:loading?'個股貢獻讀取中':'成分股貢獻資料不足'}{row.leader?` · 主要來自 ${row.leader.name}`:''}{!row.complete?' · 部分期間':''}</p></button>):<p className="td-note">{sectors.some(s=>s.amount!==null)?`此基準日沒有${positive?'淨流入':'淨流出'}板塊。`:'已取得行情，板塊法人明細續讀中。'}</p>}</div>)}
    <p className="td-footnote">淨額依最新收盤價估算 · 同主力股／成分高度重疊板塊已去重</p>
   </section>
   <section className="td-card td-unusual-card"><div className="td-card-heading"><h2>法人異常</h2><button onClick={onRanking}>看全部 <ArrowRight size={14}/></button></div>
    {([[homeBuy.length?homeBuy:abnormal.filter(r=>r.amount>0).slice(0,3),'被大買',true],[homeSell.length?homeSell:abnormal.filter(r=>r.amount<0).slice(-3).reverse(),'被大賣',false]] as const).map(([rows,title,positive])=><div className="td-stock-group" key={title}><h3><i className={positive?'td-dot td-dot-up':'td-dot td-dot-down'}/>{title}</h3>{rows.length?rows.map(row=><button key={row.symbol} onClick={()=>onAnalyze(row.symbol)}><span><b>{row.name}</b> <small>{row.symbol}</small></span><span className={(row.pct||0)>=0?'td-up':'td-down'}>{signed(row.pct)}</span><strong className={positive?'td-up':'td-down'}>{money(row.amount)}</strong><ArrowRight size={12}/></button>):<p className="td-note">{loading?'法人明細續讀中…':facts.length?'基準日未出現此方向的法人淨額。':'已保留行情，法人明細正由來源續讀。'}</p>}</div>)}<p className="td-footnote">優先顯示 Z20 異常；未達門檻時顯示當日淨額觀察，非個別大戶交易辨識</p>
   </section>
   <button className="td-replay-entry" onClick={()=>{setSector('');setReplay(true);}}><span><b>板塊資金輪動回放</b><small>近 20 個交易日，資金怎麼移動</small></span><ArrowRight size={20}/></button>
   <InstitutionalSignals snapshot={enriched} stocks={facts} onPick={onAnalyze}/>
  </>
  {drawer&&enriched&&<TodaySectorDrawer snapshot={enriched} stocks={facts} name={drawer} onClose={()=>setDrawer('')} onPick={onAnalyze} onReplay={()=>{setSector(drawer);setReplay(true);}}/>}
  {replay&&enriched&&<SectorRotationPlayback onPick={onAnalyze} snapshot={enriched} stocks={facts} loading={loading} initialSector={sector} onClose={()=>setReplay(false)}/>}
 </div>;
}
