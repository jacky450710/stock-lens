// SYNTHETIC LOCAL UI/RULE FIXTURES ONLY. No prices here are live market evidence.
import {normalizeFugle60m} from '../lib/fugle-60m';
import type {CdpReference} from '../lib/cdp-resonance';
export const PREVIEW_AS_OF='2026-10-18T04:00:00Z';
export function cdpHourFixture(direction:'up'|'down'|'flat'='up'){
 const rows:{date:string;open:number;high:number;low:number;close:number;volume:number}[]=[];
 for(let day=21;day<=46;day++){
  const d=new Date(Date.UTC(2026,8,day));if([0,6].includes(d.getUTCDay()))continue;
  for(let h=9;h<=13;h++)rows.push({date:`${d.toISOString().slice(0,10)}T${String(h).padStart(2,'0')}:00:00+08:00`,open:100,high:105,low:95,close:100,volume:10});
 }
 const data=rows.slice(-65);const closes=direction==='up'?[101,102,103]:direction==='down'?[99,98,97]:[100,100,100];
 data.slice(-3).forEach((r,i)=>r.close=closes[i]);
 const snapshot=normalizeFugle60m({symbol:'2330',exchange:'TWSE',market:'TSE',timeframe:'60',data},'2330','上市',new Date(PREVIEW_AS_OF));
 const reference:CdpReference={symbol:'2330',sourceTradeDate:'2026-10-15',applicableTradeDate:snapshot.dataDate,ohlc:{high:104,low:96,close:100},levels:{AH:108,NH:104,CDP:100,NL:96,AL:92},calculationVersion:'synthetic-preview-only'};
 return {snapshot,reference};
}
