import sax from 'sax';
import {stockIdentity} from './stock-universe';
import officialSnapshot from './data/official-fundamentals-snapshot.json';
import {classifyStock,officialIndustryName} from './market-themes';
export type NewsCategory='company'|'earnings'|'industry'|'policy'|'supplyChain';
export type StockNews={title:string;url:string;date:string;source:string;topic:string;publishedAt?:string;stockSymbol?:string;companyName?:string;relevanceScore?:number;category?:NewsCategory;tag?:string;relatedTickers?:string[];companyMatch?:boolean;scope?:'stock'|'industry'};
export const cleanNewsText=(s:unknown)=>String(s??'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&nbsp;/g,' ').trim();
const normalize=(s:string)=>s.replaceAll('臺','台').toLowerCase();
const aliases:Record<string,string[]>={'2330':['台積電','台灣積體電路','TSMC'],'2303':['聯電','聯華電子','UMC'],'2383':['台光電','Elite Material'],'2317':['鴻海','Hon Hai','Foxconn'],'6488':['環球晶','環球晶圓','GlobalWafers']};
export function newsContext(symbol:string,name=''){
 const stock=stockIdentity(symbol),classification=classifyStock(symbol,null),companyName=stock?.name||(name&&!/^\d+$/.test(name)?name:symbol);
 const companyAliases=[...new Set([companyName,companyName.replace(/(?:[*＊]|-KY)+$/gi,''),name,stock?.fullName,...(aliases[symbol]||[])].filter((s):s is string=>!!s&&!/^\d+$/.test(s)))];
 const profile=stock&&(officialSnapshot.profiles[stock.market as '上市'|'上櫃'] as Record<string,string>[]|undefined)?.find(r=>String(r['公司代號']??r.SecuritiesCompanyCode)===symbol);
 const sector=officialIndustryName(profile?.['產業別']??profile?.SecuritiesIndustryCode);
 const industryKeywords=[...new Set([classification.subSector,...classification.tags,sector,classification.officialSector,stock?.industry]
  .filter((word):word is string=>!!word&&!/待分類|待確認|^其他$|^其他業$/.test(word))
  .map(word=>word.replace(/(?:工業|業)$/,'')||word))];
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
  const relevanceScore=direct?100:providerMatch?90:industryHits?Math.min(85,60+industryHits*10):0;
  if(relevanceScore<70)return [];
  const key=normalized.replace(/\s/g,'');if(seen.has(key))return [];seen.add(key);
  const category=classifyNewsTitle(title);return [{...item,title,date:new Date(time).toISOString(),publishedAt:new Date(time).toISOString(),stockSymbol:id,companyName:context.companyName,relevanceScore,scope:direct||providerMatch?'stock' as const:'industry' as const,category:category.category,tag:category.tag,topic:category.category==='earnings'?'營運財報':category.tag}];
 }).sort((a,b)=>(b.relevanceScore-a.relevanceScore)||(classifyNewsTitle(b.title).priority-classifyNewsTitle(a.title).priority)||Date.parse(b.date)-Date.parse(a.date)).slice(0,20);
}
function parseGoogleRss(xml:string):StockNews[]{
 const parser=sax.parser(true),rows:StockNews[]=[];
 let item:Record<string,string>|null=null,field='',rss=false;
 const tags:string[]=[];
 parser.onopentag=node=>{
  const name=node.name.toLowerCase(),parent=tags.at(-1);
  tags.push(name);
  if(tags.length===1)rss=name==='rss';
  if(name==='item'&&parent==='channel')item={};
  else if(item&&parent==='item'&&['title','source','link','pubdate'].includes(name))field=name;
 };
 parser.ontext=parser.oncdata=text=>{if(item&&field)item[field]=(item[field]||'')+text;};
 parser.onclosetag=()=>{
  const tag=tags.pop();
  if(tag===field)field='';
  if(tag!=='item'||!item)return;
  const source=cleanNewsText(item.source),title=cleanNewsText(item.title),suffix=' - '+source;
  rows.push({title:source&&title.endsWith(suffix)?title.slice(0,-suffix.length):title,
   url:(item.link||'').trim(),source:source||'Google 新聞',date:(item.pubdate||'').trim(),topic:''});
  item=null;
 };
 parser.write(xml).close();
 if(!rss)throw Error('NEWS_RSS_SCHEMA_INVALID');
 return rows;
}
export async function stockNews(id:string,name:string,request:typeof fetch=fetch){
 const context=newsContext(id,name);
 const query=[id,...context.companyAliases.slice(0,2)].map(word=>'"'+word.replaceAll('"','')+'"').join(' OR ');
 const sources:{source:string;status:string;count:number;errorReason:string|null}[]=[];
 async function load(label:string,fetchRows:()=>Promise<StockNews[]>){
  try{const rows=await fetchRows();sources.push({source:label,status:'ready',count:rows.length,errorReason:null});return rows;}
  catch{sources.push({source:label,status:'unavailable',count:0,errorReason:'NEWS_PROVIDER_FAILED'});return [];}
 }
 function google(terms:string,label:string){
  return load(label,async()=>{
   const url=new URL('https://news.google.com/rss/search');
   url.search=new URLSearchParams({q:'('+terms+') when:14d',hl:'zh-TW',gl:'TW',ceid:'TW:zh-Hant'}).toString();
   const response=await request(url.toString(),{signal:AbortSignal.timeout(4500),headers:{Accept:'application/rss+xml, application/xml'}});
   if(!response.ok)throw Error('NEWS_HTTP_ERROR');
   return parseGoogleRss(await response.text());
  });
 }
 const select=(rows:StockNews[])=>selectNews(rows,id,context.companyName);
 const [rss,cnyes]=await Promise.all([google(query,'Google 新聞・個股'),load('鉅亨網',async()=>{
  const response=await request('https://api.cnyes.com/media/api/v1/search?'+new URLSearchParams({q:context.companyName,limit:'20'}),{signal:AbortSignal.timeout(3500)});
  if(!response.ok)throw Error('NEWS_HTTP_ERROR');
  const {items}=await response.json();
  return items.data.flatMap((v:any)=>{
   if(!/^\d+$/.test(String(v.newsId)))return [];
   const stamp=Number(v.publishAt),time=Number.isFinite(stamp)?stamp*(stamp<1e12?1000:1):Date.parse(v.publishAt);
   return Number.isFinite(time)?[{title:cleanNewsText(v.title),url:'https://news.cnyes.com/news/id/'+v.newsId,date:new Date(time).toISOString(),source:'鉅亨網',topic:''}]:[];
  });
 })]);
 const primary=select([...rss,...cnyes]),company=primary.filter(item=>item.scope==='stock');
 let news=company;
 if(!company.length&&context.industryKeywords.length){
  const terms=context.industryKeywords.slice(0,4).map(k=>'"'+k.replaceAll('"','')+'"').join(' OR ');
  news=select([...primary,...await google(terms,'Google 新聞・產業')]);
 }
 return {news,sources,query,industryKeywords:context.industryKeywords,statuses:sources.map(s=>s.source+'：'+(s.status==='ready'?s.count+' 筆':'暫不可用'))};
}
