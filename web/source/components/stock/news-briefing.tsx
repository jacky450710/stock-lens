'use client';
import {withRequestTimeout} from '@/lib/request-timeout';

import {useEffect,useState} from 'react';
import {chineseStockName} from '@/lib/stock-display';
import './news-briefing.css';

type Verification='官方'|'多方報導'|'未證實'|'單一報導';
type BriefItem={id:string;title:string;summary:string;verification:Verification;publishedAt:string;
 importance:'高'|'中'|'低';reportCount:number;sources:{name:string;url:string}[]};
type NewsEvent=BriefItem&{sentiment:'利多'|'利空'|'中性'};
type NewsIndex={documentType:'stock-news-verification';events:Record<string,NewsEvent>;bySymbol:Record<string,string[]>};
type Briefing={documentType:'daily-news-briefing';generatedAt:string;targetTradeDate:string;briefingDate:string;
 highlights:BriefItem[];stockUpdates:Record<string,BriefItem[]>;industryMacro:BriefItem[];unverified:BriefItem[];
 tomorrowWatch:string[];aiAssisted:boolean};
type CallSource={name:string;title:string;url:string;official:boolean};
type CallNotice={date:string|null;publishedAt:string;title:string;announcement:string;
 cancelled?:boolean;sources:CallSource[]};
type EarningsCall=CallNotice&{aiAssisted:boolean;sections:{title:string;points:{text:string;sourceIds:number[]}[]}[];
 latestAnnouncement?:CallNotice};
type EarningsCalls={documentType:'stock-earnings-calls';bySymbol:Record<string,EarningsCall>};
type Publications={news:NewsIndex;briefing:Briefing;'earnings-calls':EarningsCalls};
const documentTypes={news:'stock-news-verification',briefing:'daily-news-briefing','earnings-calls':'stock-earnings-calls'};
type Publication=Publications[keyof Publications];
const stored=new Map<keyof Publications,{value:Publication;at:number}>();
const pending=new Map<keyof Publications,Promise<Publication>>();
const ttl=120_000;
const ageLimit=7*86_400_000;
const dateFormat=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

function usePublication<K extends keyof Publications>(screen:K,active=true){
 const [value,setValue]=useState<Publication|undefined>(()=>stored.get(screen)?.value);
 useEffect(()=>{
  if(!active)return;
  let mounted=true;
  const cached=stored.get(screen);
  if(cached){setValue(cached.value);if(Date.now()-cached.at<ttl)return;}
  let request=pending.get(screen);
  if(!request){
   request=withRequestTimeout(12000,signal=>fetch('/api/today-dashboard?screen='+screen,{signal,cache:'no-store'})
    .then(async response=>{
     if(!response.ok)throw Error('NEWS_NOT_AVAILABLE');
     const data=await response.json() as Publication;
     if(data?.documentType!==documentTypes[screen])throw Error('NEWS_DOCUMENT_INVALID');
     stored.set(screen,{value:data,at:Date.now()});
     return data;
    })).finally(()=>{pending.delete(screen);});
   pending.set(screen,request);
  }
  void request.then(data=>{if(mounted)setValue(data);}).catch(()=>{});
  return()=>{mounted=false;};
 },[screen,active]);
 return value as Publications[K]|undefined;
}

function recent(stamp:string){
 const age=Date.now()-Date.parse(stamp);
 return age>=0&&age<=ageLimit;
}
const neutralText=(text:unknown)=>(typeof text==='string'?text.trim():'').replace(/買進/g,'購入').replace(/賣出/g,'出售').replace(/停損/g,'風險界線')
 .replace(/停利/g,'獲利風險').replace(/目標價/g,'估值預期');
const hasHeadline=(item:BriefItem|null|undefined)=>!!item&&(typeof item.title==='string'&&!!item.title.trim()||
 typeof item.summary==='string'&&!!item.summary.trim());
const reportCount=(item:BriefItem)=>Number.isFinite(item.reportCount)?Math.max(0,item.reportCount):0;
const itemSources=(item:BriefItem)=>Array.isArray(item.sources)?item.sources:[];
function stampText(stamp:string){
 const date=new Date(stamp);
 return Number.isFinite(date.getTime())?dateFormat.format(date):'';
}
function sourceLink(value:string|undefined){
 if(typeof value!=='string'||!value)return null;
 try{
  const url=new URL(value);
  return url.protocol==='https:'&&!url.username&&!url.password?url.href:null;
 }catch{return null;}
}

function Sources({item,all=false}:{item:BriefItem;all?:boolean}){
 const sources=itemSources(item).slice(0,all?6:1);
 return <div className="news-brief-sources">{sources.map((source,i)=>{
  const href=sourceLink(source?.url);
  return href?<a key={i} href={href} target="_blank" rel="noopener noreferrer">{neutralText(source?.name)||'來源'} ↗</a>:null;
 })}</div>;
}

export function StockNewsVerification({symbol,active=true}:{symbol:string;active?:boolean}){
 const data=usePublication('news',active);
 const ids=data?.bySymbol?.[symbol];
 const events=(Array.isArray(ids)?ids:[]).flatMap(id=>{
  const event=data?.events?.[id];
  return event&&hasHeadline(event)&&recent(event.publishedAt)?[event]:[];
 });
 const reports=events.reduce((sum,event)=>sum+reportCount(event),0);
 return <section className="panel news-brief-panel" aria-label="近 7 日消息查證">
  <div className="panel-head"><h2>近 7 日消息查證</h2>{events.length>0&&<span>{events.length} 件 · {reports} 則報導</span>}</div>
  {events.length?<ul className="news-brief-list">{events.map(item=><li key={item.id}>
   <div className="news-brief-meta"><time dateTime={item.publishedAt}>{stampText(item.publishedAt)}</time>
    <span className="news-brief-tag" data-tone={item.importance==='高'?'warm':'muted'}>{item.importance}</span>
    <span className="news-brief-tag" data-tone={item.verification==='官方'?'positive':item.verification==='未證實'?'warm':'neutral'}>{item.verification}</span>
    {item.sentiment!=='中性'&&<span className="news-brief-tag" data-tone={item.sentiment==='利多'?'warm':'cool'}>{item.sentiment}</span>}
   </div>
   <strong>{neutralText(item.title)||neutralText(item.summary)}</strong>
   {neutralText(item.title)&&neutralText(item.summary)&&item.summary!==item.title&&<p>{neutralText(item.summary)}</p>}
   <Sources item={item}/>
   {reportCount(item)>1&&<details className="news-brief-more"><summary>（另 {reportCount(item)-1} 則報導）</summary><Sources item={{...item,sources:itemSources(item).slice(1)}} all/></details>}
  </li>)}</ul>:<p className="news-brief-empty">近 7 日暫無相關新聞與重訊</p>}
 </section>;
}

function callDate(call:CallNotice){
 if(typeof call.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(call.date))return `法說日期 ${call.date}`;
 const date=typeof call.publishedAt==='string'?call.publishedAt.slice(0,10):'';
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return '';
 return `${(Array.isArray(call.sources)&&call.sources.some(source=>source?.official))?'公告':'報導'}日期 ${date}`;
}

function CallHeadline({call}:{call:CallNotice}){
 const sources=Array.isArray(call.sources)?call.sources:[];
 const href=sourceLink((sources.find(source=>source?.official)||sources[0])?.url);
 const title=neutralText(call.title);
 return href?<a className="earnings-call-headline" href={href} target="_blank" rel="noopener noreferrer">{title} ↗</a>
  :<strong className="earnings-call-headline">{title}</strong>;
}

export function StockEarningsCall({symbol,active=true}:{symbol:string;active?:boolean}){
 const data=usePublication('earnings-calls',active);
 const call=/^[1-9]\d{3}$/.test(symbol)?data?.bySymbol?.[symbol]:undefined;
 const sources=Array.isArray(call?.sources)?call.sources:[];
 const sections=Array.isArray(call?.sections)?call.sections:[];
 const latest=call?.latestAnnouncement;
 return <section className="panel news-brief-panel" aria-label="法說會重點摘要">
  <div className="panel-head"><h2>法說會重點摘要</h2></div>
  {!call?<p className="news-brief-empty">近期尚無公開法說會紀錄或摘要</p>:<div className="earnings-call-body">
   <div className="news-brief-meta">
    <span>{callDate(call)}</span>
    {call.aiAssisted===true&&<span className="news-brief-tag" data-tone="neutral">AI 協助整理</span>}
    {sources.some(source=>source?.official)&&<span className="news-brief-tag" data-tone="positive">官方公告</span>}
    {call.aiAssisted!==true&&sections.length>0&&<span className="news-brief-tag" data-tone="neutral">報導摘錄</span>}
   </div>
   <CallHeadline call={call}/>
   {sections.length?sections.map((section,index)=>section&&Array.isArray(section.points)&&<section key={index} className="earnings-call-topic">
    <h3>{neutralText(section.title)}</h3>
    <ul>{section.points.map((point,i)=>point&&neutralText(point.text)&&<li key={i}>{neutralText(point.text)}
     {Array.isArray(point.sourceIds)&&point.sourceIds.map(id=>{
      const href=Number.isInteger(id)?sourceLink(sources[id-1]?.url):null;
      return href?<a className="earnings-call-cite" key={id} href={href} target="_blank" rel="noopener noreferrer" aria-label={`引用來源 ${id}`}>[{id}]</a>:null;
     })}
    </li>)}</ul>
   </section>):<><p className="news-brief-empty">{call.cancelled?'官方公告取消本場法說會':'尚無公開法說內容整理'}</p>
    {neutralText(call.announcement)&&<p className="earnings-call-announcement">{neutralText(call.announcement)}</p>}</>}
   {sources.length>0&&<section className="earnings-call-topic"><h3>引用來源</h3>
    <ol className="earnings-call-sources">{sources.map((source,i)=>{
     const href=sourceLink(source?.url);
     return href?<li key={i}><a href={href} target="_blank" rel="noopener noreferrer">{neutralText(source.title)||neutralText(source.name)} ↗</a>
      <span>{neutralText(source.name)}</span></li>:null;
    })}</ol>
   </section>}
   {latest&&<section className="earnings-call-topic">
    <h3>較新的官方公告</h3><div className="news-brief-meta">{callDate(latest)}</div>
    <CallHeadline call={latest}/>
    <p className="news-brief-empty">{latest.cancelled?'官方公告取消本場法說會':'尚無公開法說內容整理'}</p>
    {neutralText(latest.announcement)&&<p className="earnings-call-announcement">{neutralText(latest.announcement)}</p>}
   </section>}
  </div>}
 </section>;
}

function BriefLines({items,empty}:{items:BriefItem[];empty:string}){
 const rows=Array.isArray(items)?items.filter(hasHeadline):[];
 if(!rows.length)return <p className="news-brief-empty">{empty}</p>;
 return <ul className="news-brief-list">{rows.map(item=>{
  const summary=neutralText(item.summary);
  const title=neutralText(item.title)||summary;
  const href=sourceLink(itemSources(item)[0]?.url);
  return <li key={item.id}>
   <div className="news-brief-meta">
    <span className="news-brief-tag" data-tone={item.verification==='未證實'?'warm':'neutral'}>{item.verification}</span>
    <time dateTime={item.publishedAt}>{stampText(item.publishedAt)}</time>
   </div>
   {href?<a className="news-brief-headline" href={href} target="_blank" rel="noopener noreferrer">{title}</a>
    :<span className="news-brief-headline">{title}</span>}
   {summary&&summary!==title&&<p className="news-brief-summary">{summary}</p>}
   <Sources item={item} all/>
  </li>;
 })}</ul>;
}

export function DailyNewsBriefing({watch,onPick}:{watch:string[];onPick:(symbol:string)=>void}){
 const report=usePublication('briefing');
 if(!report||!recent(report.generatedAt))return <section className="td-card news-brief-panel">
  <div className="td-card-heading"><h2>每日 AI 簡報</h2></div><p className="news-brief-empty">最新簡報尚未發布。</p>
 </section>;
 const updates=report.stockUpdates||{},watchSet=new Set(Array.isArray(watch)?watch:[]);
 const stockRows=Object.entries(updates).flatMap(([symbol,items])=>/^\d{4,6}[A-Z]?$/.test(symbol)&&Array.isArray(items)
  ?[[symbol,items.filter(item=>hasHeadline(item)&&recent(item.publishedAt))] as const]:[]).filter(([,items])=>items.length);
 const watched=stockRows.filter(([symbol])=>watchSet.has(symbol));
 const popular=stockRows.filter(([symbol])=>!watchSet.has(symbol)).sort((a,b)=>
  b[1].reduce((sum,item)=>sum+reportCount(item),0)-a[1].reduce((sum,item)=>sum+reportCount(item),0)).slice(0,5);
 const tomorrow=Array.isArray(report.tomorrowWatch)?report.tomorrowWatch.map(neutralText).filter(Boolean):[];
 const sections=[
  ['今日重點',report.highlights,'本期暫無可引用的台股重點。'],
  ['產業與國際',report.industryMacro,'本期暫無產業與國際重點。'],
  ['待查證',report.unverified,'本期沒有列入待查證的消息。'],
 ] as const;
 return <section className="td-card news-brief-panel" aria-label="每日 AI 簡報">
  <div className="td-card-heading"><h2>每日 AI 簡報</h2><span className="news-brief-tag" data-tone="neutral">{report.aiAssisted?'AI 協助整理':'規則摘要'}</span></div>
  <p className="news-brief-date">
   <span>消息日 {report.briefingDate}</span> · <span>行情日 {report.targetTradeDate}</span> · <span>{stampText(report.generatedAt)} 更新</span>
  </p>
  <section><h3>{sections[0][0]}</h3><BriefLines items={sections[0][1]||[]} empty={sections[0][2]}/></section>
  <section><h3>自選股動態</h3>
   {!watched.length&&<p className="news-brief-empty">{watchSet.size?'本期簡報暫無自選股相關消息。':'加入自選股後，相關動態會顯示在這裡。'}</p>}
   {watched.map(([symbol,items])=><section key={symbol} className="news-brief-stock"><button type="button" onClick={()=>onPick(symbol)}>{chineseStockName(symbol)} {symbol} ↗</button>
    <BriefLines items={[...items].sort((a,b)=>Number(a.verification==='未證實')-Number(b.verification==='未證實'))} empty=""/>
   </section>)}
   {popular.length>0&&<details className="news-brief-more"><summary>其他個股動態</summary>{popular.map(([symbol,items])=><section key={symbol} className="news-brief-stock">
    <button type="button" onClick={()=>onPick(symbol)}>{chineseStockName(symbol)} {symbol} ↗</button><BriefLines items={items.slice(0,1)} empty=""/>
   </section>)}</details>}
  </section>
  {sections.slice(1).map(([label,items,empty])=><section key={label}><h3>{label}</h3><BriefLines items={items||[]} empty={empty}/></section>)}
  <section><h3>明日觀察</h3>{tomorrow.length?<ul className="news-brief-watch">{tomorrow.map((text,index)=><li key={index}>{text}</li>)}</ul>:<p className="news-brief-empty">本期暫無後續觀察項目。</p>}</section>
 </section>;
}
