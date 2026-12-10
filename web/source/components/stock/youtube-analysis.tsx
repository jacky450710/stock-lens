'use client';

import {Fragment,useEffect,useState,type ReactNode} from 'react';
import {ArrowLeft,ChevronRight,Clapperboard} from 'lucide-react';
import {isStockSymbol} from '@/lib/catalog';
import {withRequestTimeout} from '@/lib/request-timeout';
import {PremiumThemeToggle} from '../../preview/premium-theme';
import './youtube-analysis.css';

type Slot='1700'|'1900'|'2300';
type Evidence={timestamp:number;quote:string};
type Stance='recommend'|'watch'|'bearish'|'mention'|'bullish'|'neutral'|'unverified';
type Claim=Evidence&{symbol:string;analyst:string|null;stance:Stance;reason?:Evidence|null;risk?:Evidence|null;
 videoId?:string;videoTitle?:string;channel?:string;publishedAt?:string};
type View=Claim&{support?:Evidence;pressure?:Evidence;turn?:Evidence};
type Caption={from:number;through:number;kind:string;language:string;chunksComplete:number;chunksTotal:number;
 chapters:{title:string;start:number;end:number}[]};
type Video={id:string;url:string;title:string;channelTitle:string;publishedAt:string|null;start:string|null;end:string|null;scheduled:string|null};
type Clip={video:Video;status:string;summary:string;summaryKind:string;claims:Claim[];curve:View[];caption:Caption;verifiedBy?:string};
type Stock={symbol:string;name:string;industry:string;market:string;stances:Stance[];opinions:Claim[];
 independentRecommendations:number;recommendationCount:number;recommendedBy:string[];newAfter1700:boolean;updated:boolean;
 consensus?:string;divergence?:string;official?:Official};
type Official={date:string;quote?:{open:number;high:number;low:number;close:number;shares:number;source:string[];fetchedAt?:string};
 institutions?:{foreign:number;trust:number;dealer:number;total:number;source:string;fetchedAt?:string};reportedShares?:number;
 companyProfileDate?:string;shares?:{shares:number;effectiveDate:string;source:string};trustCapitalPercent?:number;trustVolumePercent?:number;
 technical?:{basis:string;mas:Record<string,number|null>;support?:number;resistance?:number;source:string;fetchedAt:string};
 plan?:{entry:[number,number];target:number;stop:number;rewardRisk:number;basis:string;condition:string;invalidation:string}};
type Program={name:string;scheduledAt:string;airedEndVerified:boolean;fullReplayAvailable:boolean;fullTranscriptReviewed:boolean;notes:string[];
 parts:(Video&{airedEndVerified:boolean;fullCandidate:boolean;replayAvailable:boolean;captionCoverage?:Caption;reviewComplete:boolean})[]};
type Report={slot:Slot;asOf:string;completedAt:string;state:'rebuilt'|'complete'|'partial';videos:Clip[];focus:Stock[];curve:View[];
 overview:string;episode?:Program;gaps:string[];channels:{key:string;name:string;status:string;
 verified:{id:string;title:string;verifiedBy:string}[];
 counts:{eligible:number;analysed:number;captioned:number;noCaptions:number;duplicate:number}}[]};
type Publication={documentType:'stock-lens-youtube-analysis';schemaVersion:1;targetTradeDate:string;generatedAt:string;slots:Partial<Record<Slot,Report>>};
type PublicationState={state:'ready';publication:Publication}|{state:'loading'|'empty'|'error'};
const slots:Slot[]=['2300','1900','1700'];
const labels:Record<Slot,string>={'2300':'23:00 選股總結','1900':'19:00 晚間速報','1700':'17:00 首發版'};
const stances:Partial<Record<Stance,string>>={recommend:'明確看多推薦',watch:'觀察',bearish:'偏空',mention:'僅提及',bullish:'偏多',neutral:'中性'};
const states={complete:'已完成',partial:'已發布・部分資料',rebuilt:'依原時段重建'};
const dateTime=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',dateStyle:'short',timeStyle:'medium',hourCycle:'h23'});
const number=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:6});
const list=<T,>(value:T[]|null|undefined)=>Array.isArray(value)?value.filter(item=>item!=null):[];
const fmt=(value:number|null|undefined)=>typeof value==='number'&&Number.isFinite(value)?number.format(value):'—';
const at=(value:string|null|undefined)=>value&&Number.isFinite(Date.parse(value))?dateTime.format(new Date(value)):'—';

const isVideoId=(id:unknown):id is string=>typeof id==='string'&&/^[A-Za-z0-9_-]{11}$/.test(id);
const clips=(report:Report)=>list(report.videos).filter(clip=>isVideoId(clip.video?.id));
const verifiedVideoCount=(report:Report)=>new Set(clips(report).filter(clip=>
 (clip.status==='complete'||clip.status==='partial')&&clip.caption?.kind).map(clip=>clip.video.id)).size;

function latestSlot(publication:Publication){
 const available=slots.filter(slot=>publication.slots[slot]);
 return available.find(slot=>{
  const report=publication.slots[slot]!;
  return clips(report).length>0||list(report.focus).length>0||list(report.curve).length>0||
   (typeof report.overview==='string'&&report.overview.trim().length>0);
 })??available[0];
}

let recentPublication:{value:Publication;expires:number}|undefined;
function useYouTubePublication(){
 const [result,setResult]=useState<PublicationState>({state:'loading'});
 const [attempt,retry]=useState(0);
 useEffect(()=>{
  let active:AbortController|undefined;
  function load(){
   active?.abort();
   if(recentPublication&&recentPublication.expires>Date.now()){
    setResult({state:'ready',publication:recentPublication.value});
    return;
   }
   active=new AbortController();
   const {signal}=active;
   setResult({state:'loading'});
   void withRequestTimeout(12_000,async readSignal=>{
    const response=await fetch('/api/youtube-analysis',{signal:readSignal,cache:'no-store'});
    if(response.status===404)return {state:'empty'} as const;
    if(!response.ok)throw Error('YouTube analysis unavailable');
    const doc=await response.json() as Publication|null;
    if(doc?.documentType!=='stock-lens-youtube-analysis'||doc.schemaVersion!==1||!doc.slots||
      typeof doc.slots!=='object'||Array.isArray(doc.slots)||slots.some(slot=>
       doc.slots[slot]&&typeof doc.slots[slot]!=='object'))throw Error('Invalid YouTube analysis');
    return {state:'ready',publication:doc} as const;
   },signal).then(next=>{
    if(signal.aborted)return;
    if(next.state==='ready')recentPublication={value:next.publication,expires:Date.now()+60_000};
    setResult(next);
   }).catch(()=>{if(!signal.aborted)setResult({state:'error'});});
  }
  const stop=()=>active?.abort();
  const resume=(event:PageTransitionEvent)=>{if(event.persisted)load();};
  load();
  window.addEventListener('pagehide',stop);
  window.addEventListener('pageshow',resume);
  return ()=>{
   stop();
   window.removeEventListener('pagehide',stop);
   window.removeEventListener('pageshow',resume);
  };
 },[attempt]);
 return {result,reload:()=>retry(value=>value+1)};
}

function offset(seconds:number){
 if(!Number.isFinite(seconds)||seconds<0)return '—';
 const s=Math.floor(seconds);
 return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
}
function link(value:string){
 try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:undefined;}
 catch{return undefined;}
}
function videoLink(id:string,seconds?:number){
 return isVideoId(id)?'https://www.youtube.com/watch?v='+id+(Number.isFinite(seconds)?'&t='+Math.max(0,Math.floor(seconds!))+'s':''):'';
}
function External({url,children}:{url:string;children:ReactNode}){
 const target=link(url);
 return target?<a href={target} target="_blank" rel="noopener noreferrer">{children} ↗</a>:<>{children}</>;
}
function StockLink({symbol,children}:{symbol:string;children?:ReactNode}){
 return typeof symbol==='string'&&isStockSymbol(symbol)?
  <a className="yt-stock-link" href={`/?tab=today&stock=${encodeURIComponent(symbol)}`}>{children??symbol}</a>:
  <>{children??symbol}</>;
}
function analystName(value:unknown){
 const name=typeof value==='string'?value.trim():'';
 return name&&!['發言人未核實','—','待核實'].includes(name)?name:undefined;
}
function Quote({e,label,id}:{e?:Evidence|null;label?:string;id?:string}){
 return e?<p className="yt-quote">{label&&<b>{label} </b>}{id&&<External url={videoLink(id,e.timestamp)}>{offset(e.timestamp)}</External>} {e.quote}</p>:null;
}
function Tone({value}:{value:Stance}){
 const label=stances[value];
 return typeof label==='string'?<span className="yt-tag" data-tone={value}>{label}</span>:null;
}
function Opinions({claims,id}:{claims:Claim[];id?:string}){
 return list(claims).length>0?<ul className="yt-opinions">{list(claims).map((claim,i)=>{
  const vid=claim.videoId||id,name=analystName(claim.analyst);
  return <li key={i}><div className="yt-meta">
   <Tone value={claim.stance}/>
   {name&&<strong>{name}</strong>}
   {claim.channel&&<small>{claim.channel}</small>}
   {claim.symbol&&<small><StockLink symbol={claim.symbol}/></small>}
   {claim.publishedAt&&<small>{at(claim.publishedAt)}</small>}</div>
   {vid&&claim.videoTitle&&<External url={videoLink(vid,claim.timestamp)}>{claim.videoTitle}</External>}
   <Quote e={claim} id={vid}/><Quote e={claim.reason} label="理由" id={vid}/><Quote e={claim.risk} label="風險" id={vid}/>{claim.stance==='recommend'&&!claim.risk&&<small>無可核實的個股風險引文。</small>}
  </li>;
 })}</ul>:<p className="yt-muted">未取得可核實的個股引文。</p>;
}
function OfficialView({data}:{data?:Official}){
 if(!data)return <p className="yt-muted">尚無同日官方行情。</p>;
 const {quote,institutions,technical,shares,plan}=data;
 return <div className="yt-official">
  <h4>官方行情與法人 · {data.date}</h4>
  <dl className="yt-grid">
   {[['開盤',quote?.open],['最高',quote?.high],['最低',quote?.low],['收盤',quote?.close],['成交股數',quote?.shares],
    ['外資淨買超（股）',institutions?.foreign],['投信淨買超（股）',institutions?.trust],['自營商淨買超（股）',institutions?.dealer],
    ['法人合計（股）',institutions?.total],['已核實發行股數',shares?.shares],
    ['投本比（%）',data.trustCapitalPercent],['投信占成交量（%）',data.trustVolumePercent],
    ...[5,10,20,60].map(window=>['還原 MA'+window,technical?.mas?.[String(window)]] as const)]
    .map(([name,value])=><div key={String(name)}><dt>{name}</dt><dd>{fmt(typeof value==='number'?value:null)}</dd></div>)}
  </dl>
  <div className="yt-meta">
   {list(quote?.source).map((source,i)=><External key={i} url={source}>官方報價來源 {i+1} · {at(quote?.fetchedAt)}</External>)}
   {institutions&&<External url={institutions.source}>法人來源 · {at(institutions.fetchedAt)}</External>}
   {technical&&<External url={technical.source}>{technical.basis} · {at(technical.fetchedAt)}</External>}
   {shares?<External url={shares.source}>股本生效日 {shares.effectiveDate}</External>:<span>股本生效日尚未核實{data.reportedShares?(' · 公司資料載列 '+fmt(data.reportedShares)+' 股，出表日 '+(data.companyProfileDate||'—')):''}</span>}
  </div>
  <h4>條件式技術推估</h4>
  {plan?<><dl className="yt-grid">
   <div><dt>觀察進場區間</dt><dd>{list(plan.entry).map(fmt).join('–')||'—'}</dd></div><div><dt>波段觀察上緣</dt><dd>{fmt(plan.target)}</dd></div>
   <div><dt>防守價</dt><dd>{fmt(plan.stop)}</dd></div><div><dt>風險報酬比</dt><dd>1 : {fmt(plan.rewardRisk)}</dd></div>
   </dl><p>{plan.basis}</p><p><b>確認條件</b> {plan.condition}</p><p><b>失效條件</b> {plan.invalidation}</p></>:
   <p className="yt-muted">還原行情、條件或風報比未達計算標準。</p>}
 </div>;
}
function StockPoints({stock,ranked}:{stock:Stock;ranked:boolean}){
 const names=list(stock.recommendedBy).map(analystName).filter(Boolean);
 return <div className="yt-detail-body">
  <StockLink symbol={stock.symbol}>查看 {stock.symbol} 個股詳情 →</StockLink>
  {ranked&&list(stock.stances).map(value=><Tone key={value} value={value}/>)}
  {names.length>0&&<p><b>獨立推薦者</b> {names.join('、')}</p>}
  {stock.consensus&&<p><b>共識</b> {stock.consensus}</p>}
  {stock.divergence&&<p><b>分歧</b> {stock.divergence}</p>}
  {ranked&&<OfficialView data={stock.official}/>}
  <h4>分析師原始觀點</h4><Opinions claims={stock.opinions}/>
 </div>;
}
function StockName({stock}:{stock:Stock}){
 return <span><b>{stock.symbol} {stock.name}</b> <small>{stock.market} {stock.industry}</small>
  {stock.newAfter1700&&<span className="yt-tag">17:00 後新增</span>}
  {stock.updated&&<span className="yt-tag">觀點更新</span>}</span>;
}
function Focus({items,ranked}:{items:Stock[];ranked:boolean}){
 const [open,setOpen]=useState<string>();
 const rows=list(items);
 return <section className="yt-panel"><h2>{ranked?'獨立推薦人數排行':'焦點個股'}</h2>
  {!rows.length?<p className="yt-muted">目前沒有可核實的個股觀點。</p>:ranked?
   <table className="yt-rank-table">
    <thead><tr><th>名次</th><th>個股</th><th>推薦人數</th><th>推薦次數</th></tr></thead>
    <tbody>{rows.map((stock,index)=><Fragment key={stock.symbol}>
     <tr><td>{stock.independentRecommendations>0?index+1:'—'}</td>
      <th scope="row"><button type="button" aria-expanded={open===stock.symbol} aria-controls={`yt-stock-${stock.symbol}`}
       onClick={()=>setOpen(open===stock.symbol?undefined:stock.symbol)}><StockName stock={stock}/> {open===stock.symbol?'▴':'▾'}</button></th>
      <td>{fmt(stock.independentRecommendations)}</td><td>{fmt(stock.recommendationCount)}</td></tr>
     <tr id={`yt-stock-${stock.symbol}`} hidden={open!==stock.symbol}>
      <td colSpan={4}>{open===stock.symbol&&<StockPoints stock={stock} ranked/>}</td>
     </tr>
    </Fragment>)}</tbody>
   </table>:<div className="yt-focus">
    {rows.map(stock=><details key={stock.symbol}>
     <summary className="yt-stock-row"><StockName stock={stock}/><span>
      {list(stock.stances).map(value=><Tone key={value} value={value}/>)}
     </span></summary>
     <StockPoints stock={stock} ranked={false}/>
    </details>)}
   </div>}
 </section>;
}
function CrossChannel({views}:{views:View[]}){
 const rows=list(views);
 const tones=(['bullish','neutral','bearish'] as const).map(stance=>{
  const count=rows.filter(view=>view.stance===stance).length;
  return {stance,count};
 });
 return <section className="yt-panel"><h2>市場觀點</h2>
  {rows.length?<>
   <div className="yt-meta">{tones.map(({stance,count})=>
    <span className="yt-tag" key={stance} data-tone={stance}>{stances[stance]} {count} 則</span>)}</div>
   <details className="yt-channel-table"><summary>跨頻道多空對照</summary>
    <div className="yt-scroll" tabIndex={0} aria-label="跨頻道多空對照表"><table>
   <thead><tr><th>分析師／頻道</th><th>方向</th><th>依據</th><th>支撐</th><th>壓力</th><th>轉折條件</th><th>風險</th></tr></thead>
   <tbody>{rows.map((row,index)=><tr key={index}><th scope="row">{analystName(row.analyst)}{row.channel&&<small>{row.channel}</small>}</th>
    <td><Tone value={row.stance}/></td>
    {[row,row.support,row.pressure,row.turn,row.risk].map((e,i)=><td key={i}>{e?<Quote e={e} id={row.videoId}/>:'—'}</td>)}
   </tr>)}</tbody>
  </table></div></details></>:<p className="yt-muted">尚無可核實的大盤方向引文。</p>}
 </section>;
}
function Episode({episode,rows}:{episode:Program;rows:Stock[]}){
 const parts=list(episode.parts);
 const entries=list(rows).flatMap(row=>list(row.opinions).filter(op=>parts.some(p=>p.id===op.videoId)));
 const guests=[...new Set(entries.map(row=>analystName(row.analyst)))];
 return <section className="yt-panel"><h2>{episode.name} · 21:00 節目核對</h2>
  <p className="yt-muted">預定首播 {at(episode.scheduledAt)}</p>
  <div className="yt-meta">
   <span className="yt-tag">播畢 {episode.airedEndVerified?'已核實':'未核實'}</span>
   <span className="yt-tag">完整回放 {episode.fullReplayAvailable?'已取得':'未核實'}</span>
   <span className="yt-tag">全節目逐字稿 {episode.fullTranscriptReviewed?'已核對':'未核實'}</span>
  </div>
  {list(episode.notes).map(note=><p key={note}>{note}</p>)}
  {parts.map(p=><details className="yt-clip" key={p.id}><summary>{p.title}</summary><div className="yt-detail-body">
   <External url={videoLink(p.id)}>官方原片</External>
   <p>上架 {at(p.publishedAt)} · 首播 {at(p.start||p.scheduled)} · 結束 {at(p.end)}</p>
   {p.captionCoverage?<p>{p.captionCoverage.kind} · {offset(p.captionCoverage.from)}–{offset(p.captionCoverage.through)}</p>:<p>未取得可核實字幕。</p>}
   {list(p.captionCoverage?.chapters).map(c=><p key={c.start}><External url={videoLink(p.id,c.start)}>{offset(c.start)} {c.title}</External></p>)}
  </div></details>)}
  {guests.map(guest=><details className="yt-clip" key={guest??'programme-quotes'}><summary>{guest??'節目引文'}</summary><div className="yt-detail-body">
   <Opinions claims={entries.filter(row=>analystName(row.analyst)===guest)}/>
  </div></details>)}
 </section>;
}
function ChannelCoverage({channels,gaps}:{channels:Report['channels'];gaps:Report['gaps']}){
 const coverage=list(channels),notices=list(gaps);
 if(!coverage.length&&!notices.length)return null;
 return <details className="yt-panel yt-channels"><summary>
  頻道涵蓋與缺漏 <small>{[coverage.length&&`${coverage.length} 個頻道`,notices.length&&`${notices.length} 項提示`].filter(Boolean).join(' · ')}</small>
 </summary>
  {coverage.map(channel=><div className="yt-channel" key={channel.key}><div>
   <b>{channel.name}</b>{channel.status?.trim()&&channel.status.trim()!=='待核實'&&<small className="yt-tag">{channel.status}</small>}
   {channel.counts&&<small>新片 {fmt(channel.counts.eligible)} · 有字幕 {fmt(channel.counts.captioned)} · 納入 {fmt(channel.counts.analysed)} · 缺字幕 {fmt(channel.counts.noCaptions)} · 重複 {fmt(channel.counts.duplicate)}</small>}
  </div><div className="yt-meta">{list(channel.verified).map(ref=><External key={ref.id} url={ref.verifiedBy}>{ref.title} · 歸屬依據</External>)}</div></div>)}
  {notices.length>0&&<ul className="yt-gaps">{notices.map(gap=><li key={gap}>{gap}</li>)}</ul>}
 </details>;
}
function Clips({videos}:{videos:Clip[]}){
 return <section className="yt-panel"><h2>逐部影片</h2>
 {videos.map(clip=>{
  const names=[...new Set([...list(clip.claims),...list(clip.curve)].map(view=>analystName(view.analyst)).filter(Boolean))];
  return <details className="yt-clip" key={clip.video.id}><summary>
   <b>{clip.video.title||'影片原文'}</b><small>{clip.video.channelTitle} · {at(clip.video.publishedAt)}</small>
  </summary><div className="yt-detail-body">
   <div className="yt-meta"><External url={videoLink(clip.video.id)}>YouTube 原片</External>
    {clip.verifiedBy&&<External url={clip.verifiedBy}>頻道歸屬資料</External>}
    {clip.caption?.kind&&<span>{clip.caption.kind} · {fmt(clip.caption.chunksComplete)}/{fmt(clip.caption.chunksTotal)} 段</span>}
    {clip.status==='partial'&&<span>部分內容已整理</span>}
   </div>
   {clip.summary&&<p>{clip.summaryKind?.trim()&&clip.summaryKind.trim()!=='待核實'&&<b>{clip.summaryKind} </b>}{clip.summary}</p>}
   {names.length>0&&<p className="yt-muted">核實發言人 {names.join('、')}</p>}
   {list(clip.curve).map((view,index)=><Quote key={index} e={view} label={stances[view.stance]} id={clip.video.id}/>)}
   <Opinions claims={clip.claims} id={clip.video.id}/>
  </div></details>;
 })}
 {!videos.length&&<p className="yt-muted">本時段尚無可閱讀影片。</p>}
 </section>;
}

export function YouTubeAnalysisEntry(){
 const {result}=useYouTubePublication();
 const publication=result.state==='ready'?result.publication:undefined;
 const slot=publication?latestSlot(publication):undefined;
 const report=slot?publication?.slots[slot]:undefined;
 return <a className="yt-entry" href="/youtube-analysis">
  <span className="yt-entry-icon"><Clapperboard size={19} aria-hidden="true"/></span>
  <span className="yt-entry-copy">
   <strong>影音頻道彙整</strong>
   <small>{report&&slot&&publication?<>
    <span>{labels[slot]}</span><span>已核實 {verifiedVideoCount(report)} 部</span>
    <time dateTime={publication.generatedAt}>更新 {at(publication.generatedAt)}</time>
   </>:result.state==='loading'?'讀取最新報告…':result.state==='error'?'目前無法讀取影音報告':'尚無影音報告'}</small>
  </span>
  <ChevronRight className="yt-entry-arrow" size={17} aria-hidden="true"/>
 </a>;
}

export function YouTubeAnalysis(){
 const {result,reload}=useYouTubePublication();
 const [choice,setChoice]=useState<Slot>();
 const publication=result.state==='ready'?result.publication:undefined;
 const slot=publication&&(choice&&publication.slots[choice]?choice:latestSlot(publication));
 const selected=slot?publication?.slots[slot]:undefined;
 return <main className="yt-analysis">
  <header className="yt-header"><div><a className="yt-home-link" href="/?tab=today"><ArrowLeft size={15} aria-hidden="true"/> 熱力圖</a><h1>影音頻道彙整</h1></div><PremiumThemeToggle/></header>
  {publication&&<p className="yt-muted">交易日 {publication.targetTradeDate} · 最後更新 {at(publication.generatedAt)}</p>}
  <nav className="yt-tabs" aria-label="報告時段">
   {slots.map(key=>{
    const report=publication?.slots[key];
    return <button type="button" key={key} aria-pressed={slot===key} disabled={!report} onClick={()=>setChoice(key)}>
     <span>{labels[key]}</span><small>{report?states[report.state]??'已發布':'尚未發布'}</small>
    </button>;
   })}
  </nav>
  {result.state==='loading'&&<p role="status">報告載入中…</p>}
  {(result.state==='empty'||result.state==='ready'&&!selected)&&<p>尚未收到交易日的影音報告。</p>}
  {result.state==='error'&&<p role="status">目前無法讀取影音報告。 <button type="button" className="yt-retry" onClick={reload}>重新載入</button></p>}
  {selected&&<div className="yt-report" key={slot}>
   <div className="yt-meta"><span>已核實 {verifiedVideoCount(selected)} 部</span><span>資料截止 {at(selected.asOf)}</span><span>整理完成 {at(selected.completedAt)}</span></div>
   {selected.overview&&<section className="yt-panel"><h2>時段摘要</h2><p>{selected.overview}</p></section>}
   <Focus items={selected.focus} ranked={slot==='2300'}/>
   <CrossChannel views={selected.curve}/>
   <Clips videos={clips(selected)}/>
   {slot==='2300'&&selected.episode&&<Episode episode={selected.episode} rows={selected.focus}/>}
   <ChannelCoverage channels={selected.channels} gaps={selected.gaps}/>
  </div>}
  <footer className="yt-muted">原片觀點與條件式技術推估僅供研究參考。價位不保證成交或獲利。</footer>
 </main>;
}
