import {assertInstitutionalShares} from './institutional-units';
/** One bounded read-only continuation chain; never retry a failed page. Shared by both builds. */
export async function loadInstitutionalHistory(symbol:string,through:string,signal:AbortSignal,onPage:(state:any)=>void,read:typeof fetch=fetch){
 const rows=new Map<string,any>();let before='',calendar:string[]|null=null,anchor='',pages=0;const cursors=new Set<string>();
 for(;pages<15;pages++){
  const r=await read('/api/institutional?symbol='+encodeURIComponent(symbol)+'&before='+before,{cache:'no-store',signal});const j=await r.json();if(!r.ok||!j.history)throw Error(j.errorCode||'INSTITUTIONAL_HISTORY_UNAVAILABLE');const h=j.history;
  if(h.symbol!==symbol||!h.calendarVerified||!Array.isArray(h.calendarDates)||h.calendarDates.length!==60||!Array.isArray(h.days)||!Array.isArray(h.pageDates)||h.pageDates.length>4||h.through<through||anchor&&h.through!==anchor)throw Error('INSTITUTIONAL_HISTORY_IDENTITY_INVALID');
  anchor=h.through;if(calendar&&JSON.stringify(calendar)!==JSON.stringify(h.calendarDates))throw Error('INSTITUTIONAL_HISTORY_CALENDAR_CHANGED');calendar=h.calendarDates;
  if(h.pageDates.some((d:string)=>!calendar!.includes(d)||before&&d>before))throw Error('INSTITUTIONAL_HISTORY_PAGE_INVALID');
  for(const d of h.days){assertInstitutionalShares(d);if(d.id!==symbol||!h.pageDates.includes(d.date)||d.market!==h.market||!d.source)throw Error('INSTITUTIONAL_HISTORY_ROW_IDENTITY_INVALID');const old=rows.get(d.date);if(old&&['foreign','trust','dealer','total','source','market'].some(k=>old[k]!==d[k]))throw Error('INSTITUTIONAL_DUPLICATE_DATE_CONFLICT');rows.set(d.date,d);}
  const days=[...rows.values()].sort((a,b)=>a.date.localeCompare(b.date)),missingDates=calendar!.filter(d=>!rows.has(d));
  onPage({symbol,days,calendarDates:calendar,date:anchor,market:h.market,pages:pages+1,missingDates,errors:h.errors||[],unit:'shares',verified:true});
  if(h.errors?.some((e:any)=>e.errorCode!=='OFFICIAL_INSTITUTIONAL_SYMBOL_MISSING'))throw Error(h.errors.find((e:any)=>e.errorCode!=='OFFICIAL_INSTITUTIONAL_SYMBOL_MISSING').errorCode);
  if(!h.nextBefore)return {days,calendarDates:calendar,through:anchor,pages:pages+1,missingDates,complete:missingDates.length===0};
  const oldest=[...h.pageDates].sort()[0],i=calendar!.indexOf(oldest);if(i<=0||h.nextBefore!==calendar![i-1]||cursors.has(h.nextBefore)||before&&h.nextBefore>=before)throw Error('INSTITUTIONAL_CURSOR_DID_NOT_ADVANCE');cursors.add(h.nextBefore);before=h.nextBefore;
 }
 throw Error('INSTITUTIONAL_HISTORY_PAGE_LIMIT');
}
