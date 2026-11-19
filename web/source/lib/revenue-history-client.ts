import {readApiJson} from './client-api-error';
import {revenueMonths,revenueWindow} from './revenue-window';
const resumes=new Map<string,{at:number;anchor:string;rows:any[]}>();

/** Keep published or previously read months when an individual archive request fails. */
export async function loadRevenueHistory(symbol:string,signal:AbortSignal,onPage:(state:any)=>void,read:typeof fetch=fetch,seed:any[]=[]){
 const hit=resumes.get(symbol),rows=new Map<string,any>();
 for(const row of [...seed,...(hit&&Date.now()-hit.at<900000?hit.rows:[])]){
  if(row.symbol===symbol&&/^\d{4}-\d{2}$/.test(row.month)&&row.verified===true&&Number.isSafeInteger(row.revenue)&&row.revenue>=0&&row.source&&Number.isFinite(Date.parse(row.fetchedAt)))rows.set(row.month,row);
 }
 let anchor='',requested:string|null=null,market=seed.find(r=>r.symbol===symbol&&['上市','上櫃'].includes(r.market))?.market||'';
 const attempted=new Set<string>(),failures=new Map<string,any>();
 const provisional=()=>revenueMonths(new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}).slice(0,7),2)[0];

 for(let page=0;page<24;page++){
  if(signal.aborted)throw new DOMException('Aborted','AbortError');
  const query=requested?'&anchor='+anchor+'&months='+encodeURIComponent(requested):'';
  try{
   const response=await read('/api/stock?id='+encodeURIComponent(symbol)+'&revenueHistory=1'+query,{signal,cache:'no-store'});
   const result=await readApiJson(response);
   if(result.symbol!==symbol||!['上市','上櫃'].includes(result.market)||market&&market!==result.market||result.unit!=='TWD'||
    anchor&&result.anchor!==anchor||!Array.isArray(result.rows)||!Array.isArray(result.pageMonths)||result.pageMonths.length<1||
    result.pageMonths.length>4||new Set(result.pageMonths).size!==result.pageMonths.length||
    requested&&(result.pageMonths.length!==1||result.pageMonths[0]!==requested))throw Error('REVENUE_PAGE_IDENTITY_INVALID');
   const expected=revenueMonths(result.anchor);
   if(JSON.stringify(expected)!==JSON.stringify(result.expectedMonths)||result.pageMonths.some((m:string)=>!expected.includes(m)))throw Error('REVENUE_CALENDAR_INVALID');
   const verified=revenueWindow(result.rows,symbol,result.anchor);
   if(verified.rows.some(row=>row.market!==result.market||!result.pageMonths.includes(row.month)))throw Error('REVENUE_PAGE_ROW_INVALID');
   anchor=result.anchor;
   market=result.market;
   for(const m of result.pageMonths)attempted.add(m);
   for(const e of result.errors||[])failures.set(e.month,e);
   for(const row of verified.rows){
    const old=rows.get(row.month);
    if(!old||Date.parse(row.fetchedAt)>=Date.parse(old.fetchedAt))rows.set(row.month,row);
    failures.delete(row.month);
   }
   const limited=(result.errors||[]).find((e:any)=>/HTTP_(?:401|429)$/.test(e.errorCode));
   if(limited&&failures.has(limited.month))throw Object.assign(Error(limited.errorCode),{status:Number(limited.errorCode.slice(-3))});
  }catch(error:any){
   if(signal.aborted||[400,401,402,403,429].includes(error?.status)||/REVENUE_(?:PAGE|ROW|CALENDAR)_/.test(error?.message||''))throw error;
   anchor||=provisional();
   const month=requested||anchor;
   attempted.add(month);
   failures.set(month,{month,errorCode:error?.errorCode||'REVENUE_HISTORY_UNAVAILABLE'});
  }
  const expected=revenueMonths(anchor);
  const window=revenueWindow([...rows.values()].filter(row=>expected.includes(row.month)),symbol,anchor);
  const state={...window,market,pages:page+1,errors:[...failures.values()]};
  if(resumes.size>=16&&!resumes.has(symbol))resumes.delete(resumes.keys().next().value!);
  if(state.rows.length)resumes.set(symbol,{at:Date.now(),anchor,rows:state.rows});
  onPage(state);
  requested=state.missingMonths.filter(m=>!attempted.has(m)).at(-1)||null;
  if(state.complete||!requested)return state;
 }
}
