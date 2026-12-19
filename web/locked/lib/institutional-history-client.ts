import {VERIFIED_2026_CLOSURES} from './institutional-calendar-evidence';
import {validDate} from './data-integrity';
import {assertInstitutionalShares} from './institutional-units';
// Market data only, never credentials/member state. Survives SPA remounts; new page
// requests still pass the normal member boundary. No browser input enters D1.
const resumes=new Map<string,{at:number;anchor:string;calendar:string[];rows:any[]}>();
export async function loadInstitutionalHistory(symbol:string,through:string,signal:AbortSignal,onPage:(state:any)=>void,read:typeof fetch=fetch){
 const hit=resumes.get(symbol),rows=new Map<string,any>((hit&&hit.anchor===through&&Date.now()-hit.at<900000?hit.rows:[]).map(r=>[r.date,r]));let calendar:string[]|null=null,anchor='',market:string|null=null,pages=0,requested:string[]|null=null;
 const failures=new Map<string,any>();const attempted=new Set<string>(),emit=(errors:any[]=[])=>{const days=[...rows.values()].filter(d=>calendar!.includes(d.date)).sort((a,b)=>a.date.localeCompare(b.date)),missingDates=calendar!.filter(d=>!rows.has(d));if(resumes.size>=16&&!resumes.has(symbol))resumes.delete(resumes.keys().next().value!);resumes.set(symbol,{at:Date.now(),anchor,calendar:calendar!,rows:days});const state={symbol,days,calendarDates:calendar,date:anchor,pages,missingDates,errors,unit:'shares',verified:true,market:days[0]?.market};onPage(state);return state;};
 // Max 20 bounded pages/run, each expected date attempted at most once/run.
 // Bootstrap the current official calendar before sending any old resume dates.
 while(pages<20){
  const query=requested?'&dates='+encodeURIComponent(requested.join(',')):'&before=';
  const r=await read('/api/institutional?symbol='+encodeURIComponent(symbol)+query+'&refresh=1',{cache:'no-store',signal}),j=await r.json();if(!r.ok||!j.history)throw Error(j.errorCode||'INSTITUTIONAL_HISTORY_UNAVAILABLE');const h=j.history;pages++;
  if(!['上市','上櫃'].includes(h.market)||!validDate(h.through)||h.symbol!==symbol||!h.calendarVerified||!Array.isArray(h.calendarDates)||(h.publicationComplete===true?h.calendarDates.length<1||h.calendarDates.length>60:h.calendarDates.length!==60)||!Array.isArray(h.days)||!Array.isArray(h.pageDates)||h.pageDates.length<1||h.pageDates.length>4||h.through<through||anchor&&h.through!==anchor||new Set(h.pageDates).size!==h.pageDates.length)throw Error('INSTITUTIONAL_HISTORY_IDENTITY_INVALID');
  // A published page already carries every available row. Never mix in a
  // previous same-date release from SPA memory or request its gaps again.
  if(h.publicationComplete===true){
   if(!h.generationId||h.generationId!==j.generationId||!Array.isArray(h.retainedDays))throw Error('INSTITUTIONAL_HISTORY_IDENTITY_INVALID');
   rows.clear();
  }
  if(new Set(h.calendarDates).size!==h.calendarDates.length||h.calendarDates.at(-1)!==h.through||h.calendarDates.some((d:string,i:number)=>!validDate(d)||VERIFIED_2026_CLOSURES.includes(d)||i>0&&d<=h.calendarDates[i-1]))throw Error('INSTITUTIONAL_HISTORY_CALENDAR_INVALID');
  if(new Set(h.days.map((d:{date:string})=>d.date)).size!==h.days.length)throw Error('INSTITUTIONAL_DUPLICATE_DATE_CONFLICT');
  if(market&&market!==h.market)throw Error('INSTITUTIONAL_HISTORY_ROW_IDENTITY_INVALID');market=h.market;
  anchor=h.through;if(calendar&&JSON.stringify(calendar)!==JSON.stringify(h.calendarDates))throw Error('INSTITUTIONAL_HISTORY_CALENDAR_CHANGED');calendar=h.calendarDates;
  if(h.pageDates.some((d:string)=>!calendar!.includes(d))||requested&&JSON.stringify([...requested].sort())!==JSON.stringify([...h.pageDates].sort()))throw Error('INSTITUTIONAL_HISTORY_PAGE_INVALID');
  for(const date of h.pageDates)attempted.add(date);
  if(h.retainedDays!==undefined&&(!Array.isArray(h.retainedDays)||h.retainedDays.length>60||new Set(h.retainedDays.map((d:{date:string})=>d.date)).size!==h.retainedDays.length))throw Error('INSTITUTIONAL_HISTORY_ROW_IDENTITY_INVALID');
  for(const d of h.retainedDays||[]){assertInstitutionalShares(d);if(d.id!==symbol||d.market!==h.market||!calendar!.includes(d.date)||!d.source)throw Error('INSTITUTIONAL_HISTORY_ROW_IDENTITY_INVALID');const old=rows.get(d.date);if(old&&['foreign','trust','dealer','total','source','market'].some(k=>old[k]!==d[k]))throw Error('INSTITUTIONAL_DUPLICATE_DATE_CONFLICT');rows.set(d.date,d);failures.delete(d.date);}
  for(const d of h.days){assertInstitutionalShares(d);if(d.id!==symbol||!h.pageDates.includes(d.date)||d.market!==h.market||!d.source)throw Error('INSTITUTIONAL_HISTORY_ROW_IDENTITY_INVALID');const old=rows.get(d.date);if(old&&['foreign','trust','dealer','total','source','market'].some(k=>old[k]!==d[k]))throw Error('INSTITUTIONAL_DUPLICATE_DATE_CONFLICT');rows.set(d.date,d);}
  for(const e of h.errors||[])failures.set(e.date,e);for(const d of h.days)failures.delete(d.date);
  const state=emit([...failures.values()]);
  // A transient failed date must not truncate all older, independently verifiable dates.
  const fatal=h.errors?.find((e:{errorCode:string})=>/HTTP_(?:401|403|429)$|RATE_LIMIT|AUTH/.test(e.errorCode)||h.market==='上櫃'&&/REDIRECT|CONTENT_TYPE/.test(e.errorCode));if(fatal)throw Error(fatal.errorCode);
  if(h.publicationComplete===true)return {...state,generationId:h.generationId,through:anchor,complete:calendar!.length===60&&!state.missingDates.length};
  if(!state.missingDates.length)return {...state,through:anchor,complete:true};
  requested=state.missingDates.filter(d=>!attempted.has(d)).slice(-4).reverse();
  if(!requested.length){const retry=[...failures.values()].find(e=>e.errorCode!=='OFFICIAL_INSTITUTIONAL_SYMBOL_MISSING');if(retry)throw Error(retry.errorCode);return {...state,through:anchor,complete:false};}
 }
 throw Error('INSTITUTIONAL_HISTORY_PAGE_LIMIT');
}
