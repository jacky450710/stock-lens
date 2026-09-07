import {memberToken,supabaseFailure} from '@/lib/supabase-server';
import {marketTheme} from '@/lib/market-themes';
import {marketSourceProxy} from '@/lib/market-source-proxy';

type FlowRow={id:string;name:string;industry:string;foreign:number;trust:number;dealer:number;total:number;close:number|null;changePct:number|null;volume:number|null;foreignStreak:number;trustStreak:number};
type InvestorDay={foreign:number;trust:number};
let cache:{at:number;data:any}|null=null;

const n=(v:unknown)=>{const s=String(v??'').replaceAll(',','').trim();return /^-?\d+(\.\d+)?$/.test(s)?Number(s):0};
const sourceHeaders={'Accept':'application/json,text/plain,*/*','Accept-Language':'zh-TW,zh;q=0.9','User-Agent':'Mozilla/5.0 (compatible; StockLens/1.0)','Referer':'https://www.twse.com.tw/'};
async function json(url:string,timeout=18000){const r=await fetch(url,{headers:sourceHeaders,signal:AbortSignal.timeout(timeout)});if(!r.ok)throw Error(`資料來源回應 ${r.status}`);return r.json()}
async function fetchT86(date:string){let last:unknown;for(const host of ['www.twse.com.tw','wwwc.twse.com.tw'])try{const j=await json(`https://${host}/rwd/zh/fund/T86?response=json&selectType=ALL&date=${date}`);if(j?.stat==='OK'&&Array.isArray(j.data)&&j.data.length)return j;last=Error(String(j?.stat||'資料為空'))}catch(e){last=e}try{const j=await marketSourceProxy({kind:'t86',date});if(j?.stat==='OK'&&Array.isArray(j.data)&&j.data.length)return j}catch(e){last=e}throw last||Error('法人資料無回應')}
function taipeiDate(offset=0){const d=new Date(Date.now()+8*3600000-offset*86400000);return d.toISOString().slice(0,10)}
function offsetDate(compact:string,offset:number){const iso=`${compact.slice(0,4)}-${compact.slice(4,6)}-${compact.slice(6,8)}`,d=new Date(`${iso}T00:00:00Z`);d.setUTCDate(d.getUTCDate()-offset);return d.toISOString().slice(0,10)}
function investorMap(data:any[][]){return new Map(data.map(r=>[String(r[0]).trim(),{foreign:n(r[4]),trust:n(r[10])}]))}
function streak(days:Map<string,InvestorDay>[],id:string,key:keyof InvestorDay){const first=days[0]?.get(id)?.[key]||0,sign=Math.sign(first);if(!sign)return 0;let count=0;for(const day of days){const value=day.get(id)?.[key]||0;if(Math.sign(value)!==sign)break;count++}return count*sign}

export async function GET(req:Request){
 try{
  await memberToken(req);
  if(cache&&Date.now()-cache.at<10*60_000)return Response.json(cache.data,{headers:{'Cache-Control':'private, max-age=300'}});
  let t86:any=null,sourceDate='';
  for(let i=0;i<10;i++){
   const date=taipeiDate(i);
   try{const j=await fetchT86(date.replaceAll('-',''));t86=j;sourceDate=String(j.date||date.replaceAll('-',''));break}catch{}
  }
  if(!t86)throw Error('法人資料來源暫時未回傳最近交易日資料');
  const [prices,companies]=await Promise.all([
   json('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL').catch(()=>[]),
   json('https://openapi.twse.com.tw/v1/opendata/t187ap03_L').catch(()=>[])
  ]);
  const pm=new Map((Array.isArray(prices)?prices:[]).map((p:any)=>[String(p.Code),p]));
  const cm=new Map((Array.isArray(companies)?companies:[]).map((c:any)=>[String(c['公司代號']||'').trim(),c]));
  const history=[investorMap(t86.data)],historyDates=[sourceDate], rawDays=[{date:sourceDate,rows:t86.data}];
  for(let i=1;i<=10&&history.length<6;i++){
   const date=offsetDate(sourceDate,i);
   try{const j=await fetchT86(date.replaceAll('-',''));history.push(investorMap(j.data));historyDates.push(String(j.date||date.replaceAll('-','')));rawDays.push({date:String(j.date||date.replaceAll('-','')),rows:j.data})}catch{}
  }
  const rows:FlowRow[]=t86.data.map((r:any[])=>{
   const id=String(r[0]).trim(),p:any=pm.get(id),c:any=cm.get(id);
   const close=p?n(p.ClosingPrice):null,change=p?n(p.Change):null,prev=close!==null&&change!==null?close-change:null;
   return{id,name:String(r[1]).trim(),industry:marketTheme(id,c),foreign:n(r[4]),trust:n(r[10]),dealer:n(r[11]),total:n(r.at(-1)),close,changePct:prev&&prev>0?change!/prev*100:null,volume:p?n(p.TradeVolume):null,foreignStreak:streak(history,id,'foreign'),trustStreak:streak(history,id,'trust')};
  }).filter((r:FlowRow)=>/^\d{4,6}$/.test(r.id)&&!/^0/.test(r.id)&&cm.has(r.id));
  // Keep every listed operating company so paired-investor rankings are complete;
  // visual components apply their own display limits.
  const leaders=[...rows].sort((a,b)=>Math.abs(b.total)-Math.abs(a.total));
  const replay=rawDays.slice(0,5).reverse().map(day=>({date:`${day.date.slice(0,4)}-${day.date.slice(4,6)}-${day.date.slice(6,8)}`,rows:day.rows.map((r:any[])=>{const id=String(r[0]).trim();return{id,name:String(r[1]).trim(),industry:marketTheme(id,cm.get(id)),foreign:n(r[4]),trust:n(r[10]),dealer:n(r[11]),total:n(r.at(-1))}}).filter((r:any)=>/^\d{4,6}$/.test(r.id)&&!/^0/.test(r.id)&&cm.has(r.id))}));
  const data={replay,date:`${sourceDate.slice(0,4)}-${sourceDate.slice(4,6)}-${sourceDate.slice(6,8)}`,rows:leaders,count:rows.length,historyDays:history.length,historyDates,source:'臺灣證券交易所 T86／每日收盤行情／公司公開營業項目',fetchedAt:new Date().toISOString()};
  cache={at:Date.now(),data};
  return Response.json(data,{headers:{'Cache-Control':'private, max-age=300'}});
 }catch(e){return supabaseFailure(e)}
}
