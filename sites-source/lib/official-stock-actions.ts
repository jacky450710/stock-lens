import {officialJSON} from './official-market-source';
import {readSnapshot,writeSnapshot} from './server-snapshot';
import type {AdjustmentAction} from './timeframes';
const reports=[['exRight/TWT49U','資料日期','股票代號','除權息前收盤價','除權息參考價'],
 ['reducation/TWTAUU','恢復買賣日期','股票代號','停止買賣前收盤價格','恢復買賣參考價'],
 ['split/TWTCAU','恢復買賣日期','ETF代號','停止買賣前收盤價格','恢復買賣參考價'],
 ['change/TWTB8U','恢復買賣日期','股票代號','停止買賣前收盤價格','恢復買賣參考價']];
const pending=new Map<string,Promise<any>>();
function iso(value:any){const p=String(value).match(/\d+/g)?.map(Number);if(!p||p.length!==3)throw Error('INVALID_ACTION_DATE');const date=`${p[0]<1911?p[0]+1911:p[0]}-${String(p[1]).padStart(2,'0')}-${String(p[2]).padStart(2,'0')}`;const parsed=new Date(date+'T00:00:00Z');if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)throw Error('INVALID_ACTION_DATE');return date;}
export function parseOfficialStockActions(payload:any,definition:string[],symbol:string,start:string,end:string):AdjustmentAction[]{
 if(/^很抱歉，沒有符合條件的資料!?$/.test(String(payload?.stat)))return [];
 if(payload?.stat!=='OK'||!Array.isArray(payload.data)||!Array.isArray(payload.fields))throw Error('OFFICIAL_ACTION_REPORT_UNAVAILABLE');
 const indices=definition.slice(1).map(field=>payload.fields.indexOf(field));if(indices.some(i=>i<0))throw Error('OFFICIAL_ACTION_SCHEMA_MISMATCH');
 return payload.data.filter((r:any[])=>String(r[indices[1]]).trim()===symbol).map((r:any[])=>{
  const date=iso(r[indices[0]]),beforePrice=Number(String(r[indices[2]]).replaceAll(',','')),afterPrice=Number(String(r[indices[3]]).replaceAll(',','')),factor=afterPrice/beforePrice;
  if(date<start||date>end||!Number.isFinite(factor)||beforePrice<=0||afterPrice<=0)throw Error('INVALID_OFFICIAL_ACTION_REFERENCE');
  return {date,beforePrice,afterPrice,factor,source:'TWSE '+definition[0]+' official reference price'};
 });
}
export async function officialStockActions(symbol:string,market:string,start:string,end:string,force=false){
 if(market!=='上市')throw Error('TWSE_ACTIONS_NOT_APPLICABLE_TO_TPEX');
 const parts=await Promise.all(reports.map(async definition=>{
  const path=definition[0],key=`stock-actions:twse:v1:${path}:${start}:${end}`;
  const fetchReport=async()=>{
   const saved=await readSnapshot<any>(key);if(!force&&saved&&Date.now()-saved.updatedAt<300_000)return saved.data;
   const u=new URL('https://www.twse.com.tw/rwd/zh/'+path);u.search=new URLSearchParams({startDate:start.replaceAll('-',''),endDate:end.replaceAll('-',''),response:'json'}).toString();
   const payload=await officialJSON(u.toString());
   // Validate even empty reports before caching them. Filter each symbol below.
   parseOfficialStockActions(payload,definition,symbol,start,end);
   await writeSnapshot(key,payload,end);return payload;
  };
  if(!pending.has(key)){const task=fetchReport().finally(()=>pending.delete(key));pending.set(key,task)}
  return parseOfficialStockActions(await pending.get(key),definition,symbol,start,end);
 }));
 return parts.flat().filter(a=>a.date>start);
}
