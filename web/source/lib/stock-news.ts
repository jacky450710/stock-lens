import catalog from './data/stocks.json';
import {classifyStock} from './market-themes';
export type NewsCategory='company'|'earnings'|'industry'|'policy'|'supplyChain';
export type StockNews={title:string;url:string;date:string;source:string;topic:string;publishedAt?:string;stockSymbol?:string;companyName?:string;relevanceScore?:number;category?:NewsCategory;tag?:string;relatedTickers?:string[];companyMatch?:boolean};
export const cleanNewsText=(s:unknown)=>String(s??'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&nbsp;/g,' ').trim();
const normalize=(s:string)=>s.replaceAll('臺','台').toLowerCase();
const aliases:Record<string,string[]>={'2330':['台積電','台灣積體電路','TSMC'],'2303':['聯電','聯華電子','UMC'],'2383':['台光電','Elite Material'],'2317':['鴻海','Hon Hai','Foxconn'],'6488':['環球晶','環球晶圓','GlobalWafers']};
export function newsContext(symbol:string,name=''){
 const stock=catalog.stocks.find(s=>s.id===symbol),classification=classifyStock(symbol,null),companyName=stock?.name||(name&&!/^\d+$/.test(name)?name:symbol);
 const companyAliases=[...new Set([companyName,name,stock?.fullName,...(aliases[symbol]||[])].filter((s):s is string=>!!s&&!/^\d+$/.test(s)))];
 const industryKeywords=[classification.subSector,...classification.tags].filter(s=>s&&s!=='待分類'&&s!=='AI'&&s!=='Server'&&s!=='GPU Server');
 return {symbol,companyName,companyAliases,industryKeywords};
}
export function classifyNewsTitle(title:string):{category:NewsCategory;tag:string;priority:number}{
 if(/法說|營收|財報|獲利|EPS|earnings/i.test(title))return {category:'earnings',tag:/法說/.test(title)?'法說':/營收/.test(title)?'營收':'財報',priority:4};
 if(/重大|重訊|董事會|併購|收購|股利|dividend|merger/i.test(title))return {category:'company',tag:'公司消息',priority:5};
 if(/訂單|接單|擴產|新產品|產能|供應鏈|量產|new product|capacity/i.test(title))return {category:'supplyChain',tag:/擴產|產能/.test(title)?'擴產':/訂單|接單/.test(title)?'接單':/新產品/.test(title)?'新產品':'供應鏈',priority:3};
 if(/政策|關稅|匯率|出口管制|tariff|export control/i.test(title))return {category:'policy',tag:/關稅|tariff/i.test(title)?'關稅':/匯率/.test(title)?'匯率':'政策',priority:1};
 return {category:'industry',tag:/PCB|CCL/i.test(title)?'PCB':/AI|人工智慧/i.test(title)?'AI':'產業',priority:2};
}
export function selectNews(items:StockNews[],id:string,name:string,now=Date.now()){
 const context=newsContext(id,name),symbolPattern=new RegExp(`(^|[^0-9])${id}([^0-9]|$)`),seen=new Set<string>();
 return items.flatMap(item=>{
  const title=cleanNewsText(item.title),date=item.publishedAt||item.date,time=Date.parse(date),normalized=normalize(title);
  let parsed:URL;try{parsed=new URL(item.url)}catch{return []}
  if(!Number.isFinite(time)||time>now||now-time>14*86400000||parsed.protocol!=='https:'||parsed.username||parsed.password||!title)return [];
  const direct=context.companyAliases.some(a=>normalized.includes(normalize(a)))||symbolPattern.test(title);
  const providerMatch=!!item.companyMatch||(item.relatedTickers||[]).some(t=>t===`${id}.TW`||t===`${id}.TWO`);
  const industryHits=context.industryKeywords.filter(k=>normalized.includes(normalize(k))).length;
  const relevantEvent=/供需|需求|供應|接單|訂單|擴產|產能|新產品|關稅|匯率|出口管制|demand|supply|capacity|tariff/i.test(title);
  if(!direct&&/台股盤勢|大盤|美股盤勢|Nasdaq|S&P 500/i.test(title))return [];
  const relevanceScore=direct?100:providerMatch?90:industryHits&&relevantEvent?Math.min(85,60+industryHits*10):0;
  if(relevanceScore<70)return [];
  const key=normalized.replace(/\s/g,'');if(seen.has(key))return [];seen.add(key);
  const category=classifyNewsTitle(title);return [{...item,title,date:new Date(time).toISOString(),publishedAt:new Date(time).toISOString(),stockSymbol:id,companyName:context.companyName,relevanceScore,category:category.category,tag:category.tag,topic:category.category==='earnings'?'營運財報':category.tag}];
 }).sort((a,b)=>(b.relevanceScore-a.relevanceScore)||(classifyNewsTitle(b.title).priority-classifyNewsTitle(a.title).priority)||Date.parse(b.date)-Date.parse(a.date)).slice(0,20);
}
const published=(v:unknown)=>{const n=typeof v==='number'?v*(v>1e12?1:1000):String(v||''),d=new Date(n);return Number.isFinite(d.getTime())?d.toISOString():''};
export async function stockNews(id:string,name:string,request:typeof fetch=fetch){
 const context=newsContext(id,name),query=[context.companyName,id,...context.companyAliases.filter(s=>s!==context.companyName).slice(0,2)].join(' ');
 const result=await Promise.allSettled([
  (async()=>{const r=await request(`https://api.cnyes.com/media/api/v1/search?q=${encodeURIComponent(context.companyName)}&limit=30`,{signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error(`HTTP_${r.status}`);const j=await r.json();if(!Array.isArray(j.items?.data))throw Error('NEWS_SOURCE_SCHEMA_INVALID');return j.items.data.filter((v:any)=>/^\d+$/.test(String(v.newsId))).map((v:any)=>({title:cleanNewsText(v.title),url:`https://news.cnyes.com/news/id/${v.newsId}`,date:published(v.publishAt),source:'鉅亨網',topic:'',companyMatch:classifyNewsTitle(cleanNewsText(v.title)).category!=='industry'&&context.companyAliases.some(a=>normalize(cleanNewsText(v.content).slice(0,180)).includes(normalize(a)))}))})(),
  (async()=>{const r=await request(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(context.companyName||id)}&quotesCount=0&newsCount=20`,{signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error(`HTTP_${r.status}`);const j=await r.json();if(!Array.isArray(j.news))throw Error('NEWS_SOURCE_SCHEMA_INVALID');return j.news.map((v:any)=>({title:cleanNewsText(v.title),url:v.link,date:published(v.providerPublishTime),source:cleanNewsText(v.publisher)||'Yahoo 財經',topic:'',relatedTickers:v.relatedTickers||[]}))})()
 ]);
 const sources=result.map((r,i)=>({source:i===0?'鉅亨網':'Yahoo 財經',status:r.status==='fulfilled'?'ready':'unavailable',count:r.status==='fulfilled'?r.value.length:0,errorReason:r.status==='rejected'?String(r.reason?.message||'NEWS_PROVIDER_FAILED'):null}));
 let news=selectNews(result.flatMap(r=>r.status==='fulfilled'?r.value:[]),id,context.companyName);
 if(news.length<5){try{
  const industry=context.industryKeywords.slice(0,3).map(k=>`"${k}"`).join(' OR ');
  const search=`((${[id,...context.companyAliases.slice(0,4).map(a=>`"${a}"`)].join(' OR ')})${industry?` OR ((${industry}) (供需 OR 訂單 OR 擴產 OR 關稅))`:''}) when:14d`;
  const r=await request(`https://news.google.com/rss/search?q=${encodeURIComponent(search)}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`,{signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error(`HTTP_${r.status}`);const xml=await r.text();if(!/<rss|<feed/i.test(xml))throw Error('NEWS_RSS_SCHEMA_INVALID');
  const rows=[...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m=>{const get=(tag:string)=>cleanNewsText(m[1].match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`))?.[1]);return {title:get('title'),url:get('link'),date:get('pubDate'),source:get('source')||'Google News',topic:''};});
  news=selectNews([...news,...rows],id,context.companyName);sources.push({source:'Google News',status:'ready',count:rows.length,errorReason:null});
 }catch(e){sources.push({source:'Google News',status:'unavailable',count:0,errorReason:e instanceof Error?e.message:'NEWS_PROVIDER_FAILED'});}}
 return {news,sources,query,industryKeywords:context.industryKeywords,statuses:sources.map(s=>`${s.source}：${s.status==='ready'?`${s.count} 筆`:(s.errorReason||'未取得')}`)};
}
