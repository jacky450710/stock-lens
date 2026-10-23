import {revenueWindow} from './revenue-window';
const resumes=new Map<string,{at:number;anchor:string;rows:any[]}>();
/** Public market rows only; each request still crosses the normal member/HMAC boundary. */
export async function loadRevenueHistory(symbol:string,signal:AbortSignal,onPage:(state:any)=>void,read:typeof fetch=fetch){
 const hit=resumes.get(symbol),rows=new Map<string,any>((hit&&Date.now()-hit.at<900000?hit.rows:[]).map(r=>[r.month,r]));let anchor='',requested:string[]|null=null;const attempted=new Set<string>(),failures=new Map<string,any>();
 for(let page=0;page<7;page++){
  const query:string=requested?'&anchor='+anchor+'&months='+encodeURIComponent(requested!.join(',')):'';
  const response:Response=await read('/api/stock?id='+symbol+'&revenueHistory=1'+query,{signal,cache:'no-store'}),j:any=await response.json();if(!response.ok)throw Error(j.errorCode||'REVENUE_HISTORY_UNAVAILABLE');
  if(j.symbol!==symbol||!['上市','上櫃'].includes(j.market)||j.unit!=='TWD'||anchor&&j.anchor!==anchor||!Array.isArray(j.pageMonths)||j.pageMonths.length<1||j.pageMonths.length>4||new Set(j.pageMonths).size!==j.pageMonths.length||requested&&JSON.stringify([...requested].sort())!==JSON.stringify([...j.pageMonths].sort()))throw Error('REVENUE_PAGE_IDENTITY_INVALID');
  if(!anchor){anchor=j.anchor;for(const m of [...rows.keys()])if(!j.expectedMonths.includes(m))rows.delete(m);}
  for(const m of j.pageMonths)attempted.add(m);for(const e of j.errors||[])failures.set(e.month,e);
  for(const r of j.rows){if(r.market!==j.market||!j.pageMonths.includes(r.month))throw Error('REVENUE_PAGE_ROW_INVALID');const old=rows.get(r.month);if(old&&old.revenue!==r.revenue)throw Error('REVENUE_MONTH_CONFLICT');rows.set(r.month,r);failures.delete(r.month);}
  const state:ReturnType<typeof revenueWindow>&{market:string;pages:number;errors:any[]}={...revenueWindow([...rows.values()],symbol,anchor),market:j.market,pages:page+1,errors:[...failures.values()]};
  if(JSON.stringify(state.expectedMonths)!==JSON.stringify(j.expectedMonths))throw Error('REVENUE_CALENDAR_INVALID');
  if(resumes.size>=16&&!resumes.has(symbol))resumes.delete(resumes.keys().next().value!);resumes.set(symbol,{at:Date.now(),anchor,rows:state.rows});onPage(state);
  // An unpublished newest month must not be replaced silently by an older anchor.
  if(!rows.has(anchor)&&j.errors?.some((e:any)=>e.month===anchor))throw Error(j.errors.find((e:any)=>e.month===anchor).errorCode);
  const fatal=j.errors?.find((e:any)=>!/^(OFFICIAL_PUBLIC_TIMEOUT|OFFICIAL_PUBLIC_BODY_TIMEOUT|OFFICIAL_PUBLIC_BUSY|MOPS_REVENUE_SYMBOL_UNAVAILABLE)$/.test(e.errorCode));if(fatal)throw Error(fatal.errorCode);
  if(state.complete)return state;requested=state.missingMonths.filter(m=>!attempted.has(m)).slice(-4).reverse();if(!requested.length)return state;
 }
 throw Error('REVENUE_HISTORY_PAGE_LIMIT');
}
