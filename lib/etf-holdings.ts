import {readSnapshot,writeSnapshot} from './server-snapshot';
export type EtfKind='active'|'passive';
export const funds={active:{id:'00981A',name:'主動統一台股增長',source:'https://www.jojoradar.com/00981A'},passive:{id:'0050',name:'元大台灣50',source:'https://www.jojoradar.com/0050'}};
type Row={id:string;name:string;shares:number;weight:number;delta:number};
const plain=(s:string)=>s.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
const number=(s:string)=>Number(s.replace(/[,%\s]/g,'').replace(/[−–]/g,'-'));
export function parseEtfHoldings(html:string){
 const text=plain(html),rows:Row[]=[];
 const dateMatch=text.match(/(?:資料日期|持股日期|更新日期|資料更新|資料時間|更新時間)\s*[:：]?\s*(\d{3,4})[\/.年-](\d{1,2})[\/.月-](\d{1,2})/);
 let dataDate:string|null=null;
 if(dateMatch){const year=+dateMatch[1]<1911?+dateMatch[1]+1911:+dateMatch[1];const candidate=`${year}-${dateMatch[2].padStart(2,'0')}-${dateMatch[3].padStart(2,'0')}`;if(Number.isFinite(Date.parse(candidate))&&new Date(candidate).toISOString().slice(0,10)===candidate)dataDate=candidate;}
 const re=/(\d{4,6})\s+([^\d]{1,28}?)\s+([\d,]+)\s+([\d.]+)\s*%?\s+([+−–-]?\s*[\d,]+)/g;let m:RegExpExecArray|null;
 while((m=re.exec(text))){const id=m[1],name=m[2].trim().replace(/趨勢$/,'').trim(),shares=number(m[3]),weight=number(m[4]),delta=number(m[5]);if(!rows.some(r=>r.id===id)&&shares>=0&&weight>=0&&weight<=100&&Number.isFinite(delta)&&name)rows.push({id,name,shares,weight,delta});}
 return {rows,dataDate};
}
const pending=new Map<EtfKind,Promise<any>>();
export async function readEtf(kind:EtfKind){return (await readSnapshot<any>(`etf-holdings:${kind}`))?.data||null;}
export function refreshEtf(kind:EtfKind,force=false):Promise<any>{
 if(pending.has(kind))return pending.get(kind)!;
 const task=(async()=>{
  const previous=await readEtf(kind);
  if(!force&&previous?.checkedAt&&Date.now()-Date.parse(previous.checkedAt)<15*60_000)return previous;
  const fund=funds[kind];
  try{
   const r=await fetch(fund.source,{cache:'no-store',headers:{'User-Agent':'Mozilla/5.0 StockLensV2/2.0','Accept-Language':'zh-TW,zh;q=0.9'},signal:AbortSignal.timeout(15000)});
   if(!r.ok)throw Error(`ETF_SOURCE_HTTP_${r.status}`);
   const {rows,dataDate}=parseEtfHoldings(await r.text());
   if(!rows.length||!dataDate)throw Error('ETF_SOURCE_ROWS_OR_REPORT_DATE_UNVERIFIED');
   if(previous?.dataDate&&dataDate<previous.dataDate)throw Error('ETF_SOURCE_DATE_REGRESSION');
   const data={kind,fund:{id:fund.id,name:fund.name},rows,dataDate,status:'ready',stale:false,errorReason:null,source:fund.source,method:'公開每日持股股數增減；作為 ETF 加減碼方向推估，不等同實際逐筆成交。',checkedAt:new Date().toISOString(),fetchedAt:new Date().toISOString()};
   await writeSnapshot(`etf-holdings:${kind}`,data,dataDate);return data;
  }catch(e){
   const errorReason=e instanceof Error?e.message:'ETF_SOURCE_UNAVAILABLE';
   if(!previous?.rows?.length)return {kind,fund:{id:fund.id,name:fund.name},rows:[],dataDate:null,status:'unavailable',stale:false,errorReason,source:fund.source};
   const retained={...previous,status:'stale',stale:true,errorReason,checkedAt:new Date().toISOString()};
   try{await writeSnapshot(`etf-holdings:${kind}`,retained,previous.dataDate)}catch{/* Keep the last confirmed snapshot. */}
   return retained;
  }
 })().finally(()=>pending.delete(kind));pending.set(kind,task);return task;
}
