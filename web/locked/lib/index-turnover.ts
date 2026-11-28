import {numberOrNull} from './data-integrity';
import {readBatchJson} from './screen-market-source';
import type {MarketName} from './today-dashboard-model';

function dateKey(input:unknown){
 const digits=String(input??'').replace(/\D/g,'');
 return digits.length===7?String(1911+Number(digits.slice(0,3)))+digits.slice(3):digits;
}
const clockKey=(v:unknown)=>String(v??'').replace(/:/g,'').padStart(6,'0');

export async function dailyIndexAmounts(market:MarketName, priorDate:string,signal?:AbortSignal){
 const target=dateKey(priorDate);
 const url=market==='TWSE'?'https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?response=json&date='+target:
  'https://www.tpex.org.tw/openapi/v1/tpex_daily_trading_index';
 const doc=await readBatchJson(url,512_000,signal);
 const result=new Map<string,number>();
 if(market==='TWSE'){
  const date=doc?.fields?.indexOf('日期'),amount=doc?.fields?.indexOf('成交金額');
  for(const row of doc?.data??[]){const v=numberOrNull(row[amount]);if(v!==null)result.set(dateKey(row[date]),v);}
 }else if(Array.isArray(doc)){
  for(const row of doc){const v=numberOrNull(row.TradeAmount);if(v!==null)result.set(dateKey(row.Date),v);}
 }
 return result;
}

// Cash per interval is the difference of two cumulative readings in the same session.
// Never convert an index level times volume into TWD.
export async function minuteIndexAmounts(market:MarketName,date:string,signal?:AbortSignal){
 const target=dateKey(date);
 const url=market==='TWSE'?'https://www.twse.com.tw/rwd/zh/afterTrading/MI_5MINS?response=json&date='+target:
  'https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStatistics?response=json&date='+date.replaceAll('-','/');
 const doc=await readBatchJson(url,512_000,signal);
 const amounts=new Map<string,number>();
 if(!doc)return amounts;
 for(const table of doc.tables??[doc]){
  if(dateKey(table.date??doc.date)!==target)continue;
  const fields:string[]=table.fields??[],ti=fields.findIndex(f=>f.includes('時間')),ai=fields.findIndex(f=>/累[積計]成交金額/.test(f));
  if(ti<0||ai<0)continue;
  const header=fields[ai],notes=header+' '+[table.notes,doc.notes].flat().join(' ');
  const unit=/百萬/.test(notes)?1e6:/[仟千]元/.test(notes)?1000:/億元/.test(notes)?1e8:/[（(]元[)）]|金額單位[：: ]+元/.test(notes)?1:null;
  if(!unit)continue;
  const last=new Map<string,number>();
  for(const row of table.data??[]){
   const clock=clockKey(row[ti]),n=numberOrNull(row[ai]);
   if(!/^\d{6}$/.test(clock)||clock<'090000'||clock>'133000'||n===null||n<0)continue;
   const minute=Number(clock.slice(0,2))*60+Number(clock.slice(2,4));
   last.set(String(minute),n*unit);
  }
  for(const [key,n] of last){
   const minute=Number(key),prev=minute===540?0:last.get(String(minute-1));
   if(prev!=null&&n>=prev)amounts.set(String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0'),n-prev);
  }
 }
 return amounts;
}
