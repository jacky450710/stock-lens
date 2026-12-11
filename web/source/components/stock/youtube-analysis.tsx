'use client';

import {useEffect,useMemo,useState,type ReactNode} from 'react';
import {ArrowLeft,ChevronRight,Clapperboard} from 'lucide-react';
import {isStockSymbol} from '@/lib/catalog';
import {withRequestTimeout} from '@/lib/request-timeout';
import {reportText,chronologicalSlots,curateYoutubeReport,isVideoId,list,videosBySlot,
 type Claim,type Clip,type Evidence,type FocusStock,type Official,type Publication,type Report,type Slot,type Stance,type View} from '@/lib/youtube-analysis-focus';
import {indexNames} from '@/lib/index-tape';
import {youtubeMarketBrief,type YouTubeMarketChips,type YouTubeMarketQuotes} from '@/lib/youtube-analysis-market';
import {PremiumThemeToggle} from '../../preview/premium-theme';
import './youtube-analysis.css';

type PublicationState={state:'ready';publication:Publication}|{state:'loading'|'empty'|'error'};
const slots=[...chronologicalSlots].reverse();
const labels:Record<Slot,string>={'2300':'23:10 選股總結','1900':'19:10 晚間速報','1700':'17:30 首發版'};
const states={complete:'已完成',partial:'已發布・部分資料',rebuilt:'依原時段重建'};
const dateTime=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',dateStyle:'short',timeStyle:'medium',hourCycle:'h23'});
const indexNumber=new Intl.NumberFormat('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2});
const signedNumber=new Intl.NumberFormat('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2,signDisplay:'exceptZero'});
const number=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:6});
const fmt=(value:number|null|undefined)=>typeof value==='number'&&Number.isFinite(value)?number.format(value):'—';
const at=(value:string|null|undefined)=>value&&Number.isFinite(Date.parse(value))?dateTime.format(new Date(value)):'—';

const verifiedVideoCount=(videos:Clip[])=>videos.filter(clip=>
 (clip.status==='complete'||clip.status==='partial')&&clip.caption?.kind).length;

function latestSlot(publication:Publication,windows:ReturnType<typeof videosBySlot>){
 const available=slots.filter(slot=>publication.slots[slot]);
 return available.find(slot=>windows[slot].length>0||
  (slot==='2300'&&(windows['1700'].length>0||windows['1900'].length>0))||
  (slot==='1700'&&publication.slots[slot]?.overview?.trim()))??available[0];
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

type MarketBrief=ReturnType<typeof youtubeMarketBrief>;

function useBriefMarket(date:string|undefined){
 const [snapshot,setSnapshot]=useState<{date:string;value:MarketBrief}|null>(null);
 useEffect(()=>{
  if(!date)return;
  const controller=new AbortController();
  function read<T>(screen:'market'|'market-chips'){
   return withRequestTimeout(8_500,async signal=>{
    const response=await fetch('/api/today-dashboard?screen='+screen,{cache:'no-store',signal});
    return response.ok?await response.json() as T:null;
   },controller.signal).catch(()=>null);
  }
  void Promise.all([
   read<YouTubeMarketQuotes>('market'),
   read<YouTubeMarketChips>('market-chips'),
  ]).then(([quotes,chips])=>{
   if(!controller.signal.aborted)setSnapshot({date,value:youtubeMarketBrief(date,quotes,chips)});
  });
  return ()=>controller.abort();
 },[date]);
 return snapshot?.date===date?snapshot?.value:null;
}

function link(value:string){
 try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:undefined;}
 catch{return undefined;}
}
function videoLink(id:string,seconds?:number){
 if(!isVideoId(id))return '';
 return 'https://www.youtube.com/watch?v='+id+(seconds===undefined?'':'&t='+Math.floor(seconds)+'s');
}
function External({url,children}:{url:string;children:ReactNode}){
 const target=link(url);
 return target?<a href={target} target="_blank" rel="noopener noreferrer">{children} ↗</a>:<>{children}</>;
}
function StockLink({symbol,children}:{symbol:string;children:ReactNode}){
 return isStockSymbol(symbol)?<a className="yt-stock-link" href={'/?tab=today&stock='+encodeURIComponent(symbol)}>{children}</a>:<>{children}</>;
}
function Timestamp({id,seconds}:{id?:string;seconds:number}){
 if(!id||!isVideoId(id)||!Number.isFinite(seconds)||seconds<0)return null;
 const time=Math.floor(seconds);
 const label=String(Math.floor(time/60)).padStart(2,'0')+':'+String(time%60).padStart(2,'0');
 return <span className="yt-timestamp"><External url={videoLink(id,time)}>{label}</External></span>;
}
function EvidenceLine({label,evidence,id}:{label:string;evidence:Evidence;id?:string}){
 return <p className="yt-evidence"><b>{label}</b>{evidence.quote} <Timestamp id={id} seconds={evidence.timestamp}/></p>;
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
   {shares&&<External url={shares.source}>股本生效日 {shares.effectiveDate}</External>}
  </div>
  <h4>條件式技術推估</h4>
  {plan?<><dl className="yt-grid">
   <div><dt>觀察進場區間</dt><dd>{list(plan.entry).map(fmt).join('–')||'—'}</dd></div><div><dt>波段觀察上緣</dt><dd>{fmt(plan.target)}</dd></div>
   <div><dt>防守價</dt><dd>{fmt(plan.stop)}</dd></div><div><dt>風險報酬比</dt><dd>1 : {fmt(plan.rewardRisk)}</dd></div>
   </dl><p>{plan.basis}</p><p><b>確認條件</b> {plan.condition}</p><p><b>失效條件</b> {plan.invalidation}</p></>:
   <p className="yt-muted">還原行情、條件或風報比未達計算標準。</p>}
 </div>;
}
function MarketBriefSection({date,report,market}:{date:string;report:Report;market?:MarketBrief|null}){
 const quotes=market?.indices;
 const publishedTimes=new Map<string,string[]>();
 const sources=[...list(quotes).map(index=>({name:indexNames[index.market],time:index.generatedAt})),
  {name:'族群行情',time:market?.sectorTime}];
 for(const {name,time} of sources){
  if(time&&Number.isFinite(Date.parse(time)))publishedTimes.set(time,[...(publishedTimes.get(time)??[]),name]);
 }
 return <section className="yt-panel" aria-labelledby="yt-market-heading">
  <header className="yt-section-head"><h2 id="yt-market-heading">一、交易日與盤勢</h2><time dateTime={date}>{date}</time></header>
  <dl className="yt-market-grid">
   {(quotes??[{market:'TWSE' as const,close:null,points:null,pct:null},{market:'TPEx' as const,close:null,points:null,pct:null}]).map(quote=>
    <div key={quote.market}><dt>{indexNames[quote.market]}</dt><dd>
     <strong>{quote.close===null?'—':indexNumber.format(quote.close)}</strong>
     {(quote.points!==null||quote.pct!==null)&&<span className="yt-market-move" data-tone={(quote.pct??quote.points??0)>0?'up':(quote.pct??quote.points??0)<0?'down':undefined}>
      {[quote.points===null?'':signedNumber.format(quote.points),quote.pct===null?'':signedNumber.format(quote.pct)+'%'].filter(Boolean).join(' · ')}
     </span>}
    </dd></div>)}
  </dl>
  <div className="yt-leaders"><b>強勢族群</b>
   {market?.leaders.length?<><div className="yt-topic-list">{market.leaders.map(sector=>
    <span key={sector.name}>{sector.name} <strong>{signedNumber.format(sector.pct)}%</strong></span>)}</div>
    <small>同日研究族群成分股平均漲幅</small></>:
    <small>{market?market.breadth.known?'暫無可列的正漲幅族群':'尚未取得同日族群行情':'行情讀取中…'}</small>}
  </div>
  <div className="yt-meta yt-data-times">
   <span>影音資料截止 <time dateTime={report.asOf}>{at(report.asOf)}</time></span>
   {report.completedAt&&<span>整理完成 <time dateTime={report.completedAt}>{at(report.completedAt)}</time></span>}
   {[...publishedTimes].map(([time,names])=><span key={time}>{names.length===3?'行情':names.join('／')}匯出 <time dateTime={time}>{at(time)}</time></span>)}
  </div>
 </section>;
}

const outlookLabels:Partial<Record<Stance,string>>={recommend:'偏多',bullish:'偏多',watch:'條件觀察',bearish:'偏空',neutral:'中性'};
function outlook(claim:Claim){
 // Only use action words when the attributed quote states the action directly.
 const explicit=!/[？?]|不(?:建議|適合|可以|能|可|要|該|應|必|用|需)|是否|如果|只要/.test(claim.quote);
 if(explicit&&claim.stance==='bearish'&&/(?:建議|應該|先|暫時)避開/.test(claim.quote))return {label:'避開',tone:'bearish'};
 if(explicit&&(claim.stance==='recommend'||claim.stance==='bullish'||claim.stance==='watch')&&
  /(?:建議|可以|可|持股)(?:先)?(?:續抱|繼續持有)/.test(claim.quote))return {label:'續抱',tone:'bullish'};
 const label=outlookLabels[claim.stance];
 return typeof label==='string'?{label,tone:claim.stance}:null;
}
function FocusEvidence({stock,date,consensus}:{stock:FocusStock;date:string;consensus:boolean}){
 const main=stock.opinions.find(claim=>reportText(claim.reason?.quote))??stock.opinions[0];
 const reason=reportText(main?.reason?.quote)?main?.reason:null;
 const risk=main?.risk&&reportText(main.risk.quote)?main:stock.opinions.find(claim=>reportText(claim.risk?.quote));
 return <div className="yt-focus-evidence">
  {main&&<EvidenceLine label={reason?'理由':'引文'} evidence={reason??main} id={main.videoId}/>}
  {risk?.risk&&<EvidenceLine label="風險" evidence={risk.risk} id={risk.videoId}/>}
  {main&&!risk?.risk&&<small>未收錄風險引文</small>}
  {consensus&&stock.official?.date===date&&<details className="yt-disclosure yt-stock-official">
   <summary>同日行情與籌碼</summary><OfficialView data={stock.official}/>
  </details>}
 </div>;
}
function FocusTable({items,date,consensus}:{items:FocusStock[];date:string;consensus:boolean}){
 const recommendations=consensus?items.filter(stock=>stock.recommendationCount>0).sort((a,b)=>
  b.recommendedBy.length-a.recommendedBy.length||b.recommendationCount-a.recommendationCount||b.videoCount-a.videoCount):[];
 return <section className="yt-panel" aria-labelledby="yt-focus-heading">
  <header className="yt-section-head"><h2 id="yt-focus-heading">二、精選留存清單</h2><small>{items.length} 檔{consensus?'重複共識股':'重點股'}</small></header>
  {!items.length?<p className="yt-muted">{consensus?'本日尚無跨時段或多部影片重複收錄的個股。':'本時段尚無符合條件的焦點個股。'}</p>:
   <table className="yt-focus-table">
    <thead><tr><th scope="col">代號／名稱</th><th scope="col">核實觀點</th><th scope="col">理由與風險</th></tr></thead>
    <tbody>{items.map(stock=>{
     const labels=new Map<string,string>();
     for(const claim of stock.opinions){
      const tag=outlook(claim);
      if(tag)labels.set(tag.label,tag.tone);
     }
     return <tr key={stock.symbol}>
      <th scope="row"><StockLink symbol={stock.symbol}><b>{stock.symbol}</b>{stock.name&&<span>{stock.name}</span>}</StockLink>
       {consensus&&<small>{stock.videoCount} 部 · {stock.opinions.length} 則</small>}</th>
      <td><div className="yt-outlooks">{[...labels].map(([label,tone])=><span className="yt-tag" data-tone={tone} key={label}>{label}</span>)}</div></td>
      <td><FocusEvidence stock={stock} date={date} consensus={consensus}/></td>
     </tr>;
    })}</tbody>
   </table>}
  {recommendations.length>0&&<details className="yt-disclosure yt-supplement">
   <summary>獨立推薦人數排行</summary>
   <ol className="yt-recommendations">{recommendations.map(stock=><li key={stock.symbol}>
    <StockLink symbol={stock.symbol}>{stock.symbol} {stock.name}</StockLink>
    <small>{stock.recommendedBy.length} 人 · {stock.recommendationCount} 次{stock.recommendedBy.length>0?' · '+stock.recommendedBy.join('、'):''}</small>
   </li>)}</ol>
  </details>}
 </section>;
}

type BriefVideo={clip:Clip;byline:string};
function videoByline(clip:Clip){
 const names=[clip.video.channelTitle,...[...list(clip.claims),...list(clip.curve)].map(item=>item.analyst)];
 return [...new Set(names.map(reportText).filter(name=>name!==undefined))].join(' · ');
}
const transcriptIntro=/^(?:(?:#{1,6}[ \t]+|\*\*|【)?(?:(?:以下|下列)(?:為|是|提供)\s*)?(?:(?:該|此|本|這部|這支)?影片的?\s*)?(?:完整的?\s*)?(?:(?:繁體中文|繁中|中文)\s*)?(?:逐字稿|(?:逐字)?轉錄(?:內容|文字|稿)?)(?:[（(](?:繁體中文|含時間戳記)[）)])?[ \t　]*(?:\*\*|】)?[ \t　]*(?:[:：][ \t]*(?:\*\*)?|\r?\n|$)\s*)+/u;
const unfinishedEnding=/(?:[、，,:：]|以及|並且|包括|達到|(?:高|約|可|將|共|預計|預估|分別|合計|累計|規模|營收|獲利|年增|月增|[漲跌增]幅|幅度|成交量|成交值|[金總]額|投資額|市[占佔]率)\s*達)$/u;
const completeWordsEndingInJi=/(?:涉及|觸及|波及|普及|提及|惠及|不及|未及|得及|莫及|所及|企及|可及)$/u;

function readableSummary(value:unknown){
 const text=reportText(reportText(value)?.replace(transcriptIntro,''));
 if(!text)return;

 // Older publications can end with a clipped conjunction or an unfinished amount.
 const ending=text.replace(/(?:…+|\.{3,})$/u,'').trimEnd();
 const unfinished=unfinishedEnding.test(ending)||(ending.endsWith('及')&&!completeWordsEndingInJi.test(ending));
 if(!unfinished)return {text,excerpt:false};
 const complete=ending.match(/^[\s\S]*(?:[。！？!?；;]|\.(?=\s|$))[」』”"'）)】\]]*/u)?.[0].trimEnd();
 return complete?{text:complete,excerpt:true}:undefined;
}

function highlightSummary(value:unknown,evidence:Evidence[]){
 const summary=readableSummary(value);
 if(summary)return {text:summary.text,label:summary.excerpt?'摘要節錄':undefined};
 for(const entry of evidence){
  const quote=readableSummary(entry.quote);
  if(quote)return {text:quote.text,label:'原片引文'};
 }
}

function SummaryText({text,label}:{text:string;label?:string}){
 const body=<p className="yt-summary-text">{text}</p>;
 return <>
  {label&&<small className="yt-summary-label">{label}</small>}
  {[...text].length>140?<details className="yt-summary-more" open>
   <summary><span className="yt-summary-expand">繼續閱讀</span><span className="yt-summary-collapse">收合</span></summary>
   {body}
  </details>:body}
 </>;
}

function VideoHighlights({videos}:{videos:BriefVideo[]}){
 return <section className="yt-panel" aria-labelledby="yt-highlight-heading">
  <header className="yt-section-head"><h2 id="yt-highlight-heading">三、影片精華摘要</h2></header>
  {videos.length===0?<p className="yt-muted">本時段尚無收錄影片。</p>:<div className="yt-highlights">
   {videos.map(({clip,byline})=>{
    const {id,title}=clip.video;
    const evidence=[...list(clip.claims),...list(clip.curve)].filter(quote=>Number.isFinite(quote.timestamp)&&quote.timestamp>=0&&reportText(quote.quote));
    const anchors=[...new Set(evidence.map(quote=>Math.floor(quote.timestamp)))];
    if(!anchors.length&&Number.isFinite(clip.caption?.from)&&clip.caption.from>=0)anchors.push(clip.caption.from);
    const summary=highlightSummary(clip.summary,evidence);
    return <article key={id} className="yt-highlight">
     {byline&&<small className="yt-byline">{byline}</small>}
     <h3><External url={videoLink(id)}>{reportText(title)??'影片原片'}</External></h3>
     {summary?<SummaryText {...summary}/>:reportText(clip.summary)&&<p className="yt-muted">尚未收錄完整摘要。</p>}
     {anchors.length>0&&<div className="yt-timeline">{anchors.slice(0,4).sort((a,b)=>a-b).map(seconds=>
      <Timestamp key={seconds} id={id} seconds={seconds}/>)}</div>}
    </article>;
   })}
  </div>}
 </section>;
}
function ChannelCoverage({channels,gaps}:{channels:Report['channels'];gaps:Report['gaps']}){
 const coverage=list(channels),notices=list(gaps).map(reportText).filter(note=>note!==undefined);
 if(!coverage.length&&!notices.length)return null;
 return <details className="yt-disclosure yt-supplement"><summary>頻道涵蓋與缺漏</summary>
  {coverage.map(channel=><div className="yt-channel" key={channel.key}>
   <b>{channel.name}</b>
   {reportText(channel.status)&&<small>{channel.status}</small>}
   {channel.counts&&<small>新片 {fmt(channel.counts.eligible)} · 納入 {fmt(channel.counts.analysed)} · 缺字幕 {fmt(channel.counts.noCaptions)}</small>}
   {list(channel.verified).map(ref=><small key={ref.id}><External url={ref.verifiedBy}>{ref.title}</External></small>)}
  </div>)}
  {notices.length>0&&<ul className="yt-gaps">{notices.map(gap=><li key={gap}>{gap}</li>)}</ul>}
 </details>;
}
const clipStates:Record<string,string>={complete:'整理完成',partial:'部分整理','no-captions':'無字幕'};
function VideoIndex({videos,report,slot}:{videos:BriefVideo[];report:Report;slot:Slot}){
 const episode=slot==='2300'?report.episode:null;
 return <section className="yt-panel" aria-labelledby="yt-index-heading">
  <header className="yt-section-head"><h2 id="yt-index-heading">四、影片索引</h2><small>{videos.length} 部</small></header>
  {!videos.length?<p className="yt-muted">本時段尚無影片索引。</p>:
   <ul className="yt-video-index">
    {videos.map(({clip,byline})=>{
     const {id,title,publishedAt}=clip.video;
     return <li key={id}><div className="yt-index-video">
      <External url={videoLink(id)}>{reportText(title)??'影片原片'}</External>
      {byline&&<small>{byline}</small>}
     </div>
     {publishedAt&&<time dateTime={publishedAt}>{at(publishedAt)}</time>}
     <small className="yt-index-status">{clipStates[clip.status]??'已收錄'}</small></li>;
    })}
   </ul>}
  {episode&&<details className="yt-disclosure yt-supplement">
   <summary>{episode.name}節目來源</summary>
   <div className="yt-meta">
    <span>{episode.airedEndVerified?'已播畢':'尚未確認播畢'}</span>
    <span>{episode.fullReplayAvailable?'有完整回放':'尚無完整回放'}</span>
    <span>{episode.fullTranscriptReviewed?'完整逐字稿已取得':'逐字稿涵蓋有限'}</span>
   </div>
   <ul className="yt-gaps">{list(episode.parts).map(part=><li key={part.id}>
    <External url={videoLink(part.id)}>{reportText(part.title)??'節目原片'}</External>
   </li>)}</ul>
  </details>}
  <ChannelCoverage channels={report.channels} gaps={report.gaps}/>
 </section>;
}
function IndependentOutlook({market,focus,curve}:{market?:MarketBrief|null;focus:FocusStock[];curve:View[]}){
 const industries=new Map<string,number>();
 for(const stock of focus){
  const industry=reportText(stock.industry);
  if(industry&&!/待分類|未分類/.test(industry))industries.set(industry,(industries.get(industry)??0)+1);
 }
 const themes=[...industries].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([name])=>name);
 const risks=new Map<string,{evidence:Evidence;videoId?:string}>();
 for(const point of curve){
  const risk=reportText(point.risk?.quote);
  if(point.risk&&risk&&!risks.has(risk))risks.set(risk,{evidence:point.risk,videoId:point.videoId});
 }
 const riskPoints=[...risks.values()].slice(0,2);
 const [listed,otc]=market?.indices.map(index=>index.pct)??[];
 const split=listed!=null&&otc!=null&&Math.sign(listed)*Math.sign(otc)<0;
 return <section className="yt-panel yt-outlook" aria-labelledby="yt-outlook-heading">
  <header className="yt-section-head"><h2 id="yt-outlook-heading">五、獨立盤勢觀察</h2></header>
  {market?.leaders.length?<p><b>主流題材</b>{market.leaders.map(sector=>sector.name).join('、')}領漲研究族群。</p>:null}
  {themes.length>0&&<p><b>影片焦點</b>{themes.join('、')}。</p>}
  {!!market?.breadth.known&&<p><b>漲跌廣度</b>上漲 {fmt(market.breadth.up)} 檔，下跌 {fmt(market.breadth.down)} 檔。{split&&'加權與櫃買方向分歧。'}</p>}
  {riskPoints.length>0?riskPoints.map(point=><EvidenceLine key={point.evidence.quote} label="風險提醒" evidence={point.evidence} id={point.videoId}/>):
   <p className="yt-muted">本時段尚無明確的盤勢風險引文。</p>}
 </section>;
}

function FivePartBrief({date,slot,report,view,rawVideos,market}:{
 date:string;slot:Slot;report:Report;view:ReturnType<typeof curateYoutubeReport>;rawVideos:Clip[];market?:MarketBrief|null;
}){
 const original=new Map(rawVideos.map(clip=>[clip.video.id,clip]));
 const videos=view.videos.map(clip=>({clip,byline:videoByline(original.get(clip.video.id)??clip)}));
 return <div className="yt-report">
  <MarketBriefSection date={date} report={report} market={market}/>
  <FocusTable items={view.focus} date={date} consensus={slot==='2300'}/>
  <VideoHighlights videos={videos}/>
  <VideoIndex videos={videos} report={report} slot={slot}/>
  <IndependentOutlook market={market} focus={view.focus} curve={view.curve}/>
 </div>;
}

export function YouTubeAnalysisEntry(){
 const {result}=useYouTubePublication();
 const publication=result.state==='ready'?result.publication:undefined;
 const windows=publication?videosBySlot(publication):undefined;
 const slot=publication&&windows?latestSlot(publication,windows):undefined;
 return <a className="yt-entry" href="/youtube-analysis">
  <span className="yt-entry-icon"><Clapperboard size={19} aria-hidden="true"/></span>
  <span className="yt-entry-copy">
   <strong>影音頻道彙整</strong>
   <small>{slot&&publication&&windows?<>
    <span>{labels[slot]}</span><span>已核實 {verifiedVideoCount(windows[slot])} 部</span>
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
 const windows=useMemo(()=>publication?videosBySlot(publication):undefined,[publication]);
 const slot=publication&&windows&&(choice&&publication.slots[choice]?choice:latestSlot(publication,windows));
 const selected=slot?publication?.slots[slot]:undefined;
 const view=useMemo(()=>publication&&windows&&slot?curateYoutubeReport(publication,windows,slot):undefined,[publication,windows,slot]);
 const market=useBriefMarket(selected?publication?.targetTradeDate:undefined);
 return <main className="yt-analysis">
  <header className="yt-header"><div><a className="yt-home-link" href="/?tab=today"><ArrowLeft size={15} aria-hidden="true"/> 熱力圖</a><h1>影音頻道彙整</h1></div><PremiumThemeToggle/></header>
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
  {publication&&slot&&selected&&view&&windows&&<FivePartBrief key={slot} date={publication.targetTradeDate}
   slot={slot} report={selected} view={view} rawVideos={windows[slot]} market={market}/>}
  <footer className="yt-muted">原片觀點與條件式技術推估僅供研究參考。價位不保證成交或獲利。</footer>
 </main>;
}
