export const DAILY_CHANGE_REVISION='official-reference-v2';
const num=(v:unknown):number|null=>typeof v==='number'&&Number.isFinite(v)?v:typeof v==='string'&&v.trim()&&Number.isFinite(Number(v))?Number(v):null;
/** Raw daily closes only: never today's open, adjusted closes or another stock. */
export function withDailyChange(row:any,bars:any[]=[]){
 if(!row)return row;row={...row,change:num(row.change),changePct:num(row.changePct??row.changePercent),changePercent:num(row.changePercent??row.changePct)};const close=num(row.close??row.price),date=row.tradeDate||row.date;if(close===null||close<=0)return row;
 const candidates=bars.filter(b=>b.date&&b.date<date&&num(b.close)!==null&&b.close>0&&(!b.symbol||b.symbol===(row.symbol||row.id))&&(!b.id||b.id===(row.symbol||row.id))).sort((a,b)=>a.date.localeCompare(b.date));const prior=candidates.at(-1),given=num(row.previousClose??row.previous??(row.verification==='OFFICIAL_CHANGE_REFERENCE'?row.reference:null)),reference=given!==null&&given>0?given:prior?.close;
 if(!Number.isFinite(reference)||reference<=0)return row;const change=Math.round((close-reference)*1e8)/1e8,percent=change/reference*100;
 return {...row,previous:reference,previousClose:reference,previousTradeDate:row.previousTradeDate||prior?.date||null,change:num(row.change)??change,changePct:num(row.changePct??row.changePercent)??percent,changePercent:num(row.changePercent??row.changePct)??percent,changeUnavailable:false,changeReferenceSource:row.changeReferenceSource||(given!==null?'provided-previous-close':prior?.source||'raw-daily-history')};
}
