import {officialPublicRead} from './official-public-read';
import {validateLiveQuote} from './live-market';
import {latestCompletedDate} from './data-integrity';
import {officialIntegerUnits} from './official-unit-integer';
import {normalizeTradeDate,marketNumber} from './canonical-market';
import type {Bar} from './analysis';
type OfficialPriceMonthBar=Bar&{turnoverValue:number|null;providerChange:number|null;source:string};
export function parseOfficialPriceMonth(payload:any,month:string,market:string):OfficialPriceMonthBar[]{
 const table=payload.tables?.find((t:any)=>t.fields?.includes('日期'))||payload;
 const fields:string[]=table.fields||[];const index=(names:string[])=>fields.findIndex(s=>names.includes(s));
 const date=index(['日期']),open=index(['開盤價','開盤']),high=index(['最高價','最高']),low=index(['最低價','最低']),close=index(['收盤價','收盤']);
 const change=index(['漲跌價差','漲跌']);
 const volume=index(['成交股數','成交仟股','成交千股']),turnover=index(['成交金額','成交仟元','成交千元']);
 if([date,open,high,low,close,volume].some(i=>i<0))throw Error('OFFICIAL_PRICE_FIELDS_UNVERIFIED');
 return (table.data||[]).flatMap((r:any[])=>{
  const rawDate=String(r[date]||'').replaceAll('/','-'),roc=rawDate.match(/^(\d{3})-(\d{2})-(\d{2})$/),tradeDate=normalizeTradeDate(roc?`${+roc[1]+1911}-${roc[2]}-${roc[3]}`:rawDate),values=[open,high,low,close,volume].map(i=>marketNumber(r[i]));
  if(!tradeDate?.startsWith(month)||values.some(v=>v===null))return [];
  const [o,h,l,c,v]=values as number[];
  if(o<=0||h<Math.max(o,c)||l>Math.min(o,c)||v<0)return [];
  const thousand=fields[volume]!=='成交股數';const money=turnover<0?null:marketNumber(r[turnover]);
  const changeText=change<0?'':String(r[change]??'').trim(),providerChange=/^[+−-]?\d[\d,]*(?:\.\d+)?$/.test(changeText)?Number(changeText.replaceAll(',','').replace('−','-')):null;
  return [{date:tradeDate,providerChange,open:o,high:h,low:l,close:c,volume:officialIntegerUnits(r[volume],thousand?1000:1),turnoverValue:money===null?null:officialIntegerUnits(r[turnover],fields[turnover]==='成交金額'?1:1000),source:market==='上櫃'?'TPEx 官方月成交行情':'TWSE 官方月成交行情'}];
 });
}
export async function officialPriceHistory(symbol:string,market:string){
 const months=Array.from({length:13},(_,i)=>{const now=new Date(Date.now()+8*3600000);return new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-i,1)).toISOString().slice(0,10)});
 const bars:Array<Bar&{turnoverValue:number|null}>=[];
 for(let i=0;i<months.length;i+=4){const result=await Promise.allSettled(months.slice(i,i+4).map(async date=>{
  const url=new URL(market==='上櫃'?'https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock':'https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY');
  url.search=new URLSearchParams(market==='上櫃'?{date:date.replaceAll('-','/'),code:symbol,response:'json'}:{date:date.replaceAll('-',''),stockNo:symbol,response:'json'}).toString();
  const r=await fetch(url,{headers:{Accept:'application/json','User-Agent':'Mozilla/5.0 StockLensV2/2.0'},signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('OFFICIAL_PRICE_SOURCE_FAILED');
  return parseOfficialPriceMonth(await r.json(),date.slice(0,7),market);
 }));for(const r of result)if(r.status==='fulfilled')bars.push(...r.value);}
 return [...new Map(bars.map(b=>[b.date,b])).values()].sort((a,b)=>a.date.localeCompare(b.date));
}

/** Narrow, official closing-quote fallback for listed ETFs outside the NAS equity universe. */
export async function listedEtfClosingQuote(symbol:string,name:string,through=latestCompletedDate(),read=officialPublicRead){
 if(!/^00[0-9]{2,3}[A-Z]?$/.test(symbol)||!/^\d{4}-\d{2}-\d{2}$/.test(through)||through>latestCompletedDate())return null;
 const url='https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY?date='+through.replaceAll('-','')+'&stockNo='+symbol+'&response=json';
 const payload=await read(url,'json',5500);
 if(payload?.stat!=='OK'||String(payload.title||'').trim().split(/\s+/)[1]!==symbol)return null;
 const bars=parseOfficialPriceMonth(payload,through.slice(0,7),'上市').filter(r=>r.date<=through).sort((a,b)=>a.date.localeCompare(b.date));
 if(new Set(bars.map(row=>row.date)).size!==bars.length)return null;
 const row=bars.at(-1),prior=bars.at(-2);
 if(!row||row.low<=0||!Number.isSafeInteger(row.volume))return null;
 const previous=prior&&row.providerChange!=null&&Math.abs(row.close-prior.close-row.providerChange)<0.005?prior:null;
 return validateLiveQuote({id:symbol,name,market:'上市',price:row.close,open:row.open,high:row.high,low:row.low,volume:row.volume,
  turnoverValue:row.turnoverValue,tradeDate:row.date,time:row.date+'T13:30:00+08:00',fetchedAt:new Date().toISOString(),
  source:'TWSE 官方月成交行情',sourceUrl:url,provider:'twse-stock-day',quoteType:'official-daily',canonical:true,
  stale:row.date<through,previous:previous?.close??null,previousTradeDate:previous?.date??null});
}
