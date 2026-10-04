type Row={id:string;name:string;shares:number;weight:number;delta:number};
const funds={active:{id:'00981A',name:'主動統一台股增長',source:'https://www.jojoradar.com/00981A'},passive:{id:'0050',name:'元大台灣50',source:'https://www.jojoradar.com/0050'}} as const;
let cache=new Map<string,{at:number,data:any}>();
const number=(s:string)=>Number(s.replaceAll(',',''));
function text(html:string){return html.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ')}
function parse(raw:string){const t=text(raw),rows:Row[]=[];
 // Public holding pages expose code, name, current shares, weight and day-over-day share change in that order.
 const re=/(\d{4})\s+([^\d]{1,28}?)\s+(\d{1,3}(?:,\d{3})+)\s+([\d.]+)\s+([+−-]\s?\d{1,3}(?:,\d{3})+)/g;let m:RegExpExecArray|null;
 while((m=re.exec(t))){const id=m[1],name=m[2].trim().replace(/趨勢$/,'').trim(),shares=number(m[3]),weight=Number(m[4]),delta=number(m[5].replace('−','-').replace(/\s/g,''));if(!rows.some(x=>x.id===id)&&Number.isFinite(delta))rows.push({id,name,shares,weight,delta})}
 return rows;
}
export async function GET(req:Request){const url=new URL(req.url),kind=url.searchParams.get('kind')==='active'?'active':'passive',force=url.searchParams.get('refresh')==='1',hit=cache.get(kind);if(!force&&hit&&Date.now()-hit.at<15*60_000)return Response.json(hit.data,{headers:{'Cache-Control':'no-store'}});const fund=funds[kind];try{const r=await fetch(fund.source,{cache:'no-store',headers:{'User-Agent':'Mozilla/5.0 StockLens/1.0','Accept-Language':'zh-TW,zh;q=0.9'},signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error(`來源回應 ${r.status}`);const html=await r.text(),rows=parse(html);if(!rows.length)throw Error('持股異動欄位暫時未解析到可核實資料');const data={kind,fund:{id:fund.id,name:fund.name},rows,source:fund.source,method:'公開每日持股股數增減；作為 ETF 加減碼方向推估，不等同實際逐筆成交。',fetchedAt:new Date().toISOString()};cache.set(kind,{at:Date.now(),data});return Response.json(data,{headers:{'Cache-Control':'no-store'}})}catch(e:any){return Response.json({error:'ETF 持股異動來源暫時無法取得',detail:String(e?.message||e),fund:{id:fund.id,name:fund.name},source:fund.source},{status:503,headers:{'Cache-Control':'no-store'}})}}
