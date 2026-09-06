export type StockNews={title:string;url:string;date:string;source:string;topic:string};
const clean=(s:unknown)=>String(s??'').replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").trim();
const normalize=(s:string)=>s.replaceAll('臺','台');
export function selectNews(items:StockNews[],id:string,name:string,now=Date.now()){
 const seen=new Set<string>();
 return items.filter(n=>{const t=Date.parse(n.date);if(!Number.isFinite(t)||t>now||now-t>14*86400000||!n.url.startsWith('https://')||!n.title)return false;const key=normalize(n.title).replace(/\s/g,'');if(seen.has(key))return false;seen.add(key);return true}).map(n=>({...n,topic:/營收|財報|獲利|EPS/i.test(n.title)?'營運財報':/法說|訂單|擴產|投資|產能/.test(n.title)?'營運動態':'市場觀察'})).sort((a,b)=>{
 const direct=(n:StockNews)=>normalize(n.title).includes(normalize(name))||new RegExp(`(^|[^0-9])${id}([^0-9]|$)`).test(n.title)?1:0;
 return direct(b)-direct(a)||Date.parse(b.date)-Date.parse(a.date);
 }).slice(0,8);
}
export async function stockNews(id:string,name:string,request:typeof fetch=fetch){
 const results=await Promise.allSettled([
  (async()=>{const r=await request(`https://api.cnyes.com/media/api/v1/search?q=${encodeURIComponent(name||id)}&limit=20`,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error(`HTTP ${r.status}`);const j=await r.json();if(!Array.isArray(j.items?.data))throw Error('欄位格式不符');return j.items.data.filter((v:any)=>{const text=normalize(clean(v.title)+' '+clean(v.content)+' '+(v.keyword||[]).join(' '));return text.includes(normalize(name))||new RegExp(`(^|[^0-9])${id}([^0-9]|$)`).test(text)}).map((v:any)=>({title:clean(v.title),url:`https://news.cnyes.com/news/id/${v.newsId}`,date:new Date(v.publishAt*1000).toISOString(),source:'鉅亨網',topic:''}))})(),
  (async()=>{const r=await request(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(name||id)}&quotesCount=0&newsCount=15`,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error(`HTTP ${r.status}`);const j=await r.json();if(!Array.isArray(j.news))throw Error('欄位格式不符');return j.news.filter((v:any)=>normalize(clean(v.title)).includes(normalize(name))||(v.relatedTickers||[]).some((s:string)=>s===`${id}.TW`||s===`${id}.TWO`)).map((v:any)=>({title:clean(v.title),url:v.link,date:new Date(v.providerPublishTime*1000).toISOString(),source:`Yahoo 財經 · ${clean(v.publisher)}`,topic:''}))})()
 ]);
 const statuses=results.map((r,i)=>`${i===0?'鉅亨網':'Yahoo 財經'}：${r.status==='fulfilled'?`已連線，${r.value.length} 筆相關標題`:r.reason?.message||'擷取失敗'}`);
 let news=selectNews(results.flatMap(r=>r.status==='fulfilled'?r.value:[]),id,name);
 if(!news.length){try{const r=await request(`https://news.google.com/rss/search?q=${encodeURIComponent(`${name||id} 股票 when:14d`)}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`,{signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error(`HTTP ${r.status}`);const xml=await r.text();news=selectNews([...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m=>{const get=(tag:string)=>clean(m[1].match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`))?.[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1'));return {title:get('title'),url:get('link'),date:get('pubDate'),source:get('source')+' · Google News 備援',topic:''}}),id,name);statuses.push('Google News：已嘗試備援')}catch{statuses.push('Google News：備援未取得')}}
 return {news,statuses};
}
