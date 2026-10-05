export function taipeiClock(now=new Date()) {
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
 const part=(type:string)=>parts.find(p=>p.type===type)!.value;
 const date=`${part('year')}-${part('month')}-${part('day')}`;
 const weekday=new Date(date+'T00:00:00Z').getUTCDay();
 return {date,minutes:Number(part('hour'))*60+Number(part('minute')),weekday};
}
export type CloseStatus={date:string;status:'BEFORE_CLOSE'|'WAITING'|'PARTIAL'|'COMPLETE'|'NON_TRADING_DAY';coverage:{twse:boolean;tpex:boolean};checkedAt?:string;nextCheckAt?:string;error?:string;historyReady?:boolean;snapshotUpdatedAt?:string;officialRevision?:string;quoteDate?:string|null;quoteRevision?:string|null;datasetStatus?:any};
export function closeStatus(coverage:{twse?:boolean;tpex?:boolean},now=new Date()):CloseStatus {
 const {date,minutes,weekday}=taipeiClock(now),c={twse:!!coverage.twse,tpex:!!coverage.tpex};
 const status=weekday===0||weekday===6?'NON_TRADING_DAY':minutes<810?'BEFORE_CLOSE':c.twse&&c.tpex?'COMPLETE':c.twse||c.tpex?'PARTIAL':'WAITING';
 return {date,status,coverage:c};
}
export function shouldCheckClose(now:Date,stored:CloseStatus|null){
 const c=taipeiClock(now);
 if(c.weekday===0||c.weekday===6||c.minutes<815)return false;
 if(stored?.date===c.date){
  if(stored.status==='COMPLETE'&&stored.historyReady)return false;
  if(stored.nextCheckAt && Date.parse(stored.nextCheckAt)>now.getTime())return false;
 }
 return true;
}
export const closeStatusLabel=(status:CloseStatus['status'])=>({BEFORE_CLOSE:'尚未收盤，顯示最近有效資料',WAITING:'等待官方今日資料',PARTIAL:'部分市場尚未完成',COMPLETE:'今日資料已完成',NON_TRADING_DAY:'週末，顯示最近有效資料'}[status]);
