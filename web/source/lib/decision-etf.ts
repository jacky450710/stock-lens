import {officialEtfRead} from './official-etf-read';
import {readEtf} from './etf-holdings';
import {stockResonance,holdingChanges} from './etf-model';
import {ETF_PRIORITY_CODES} from './etf-production-universe';

/** Read existing verified D1 holdings only. No provider fetch/backfill on stock click. */
export async function readDecisionEtf(symbol:string,marketDate:string|null){
 return decisionEtfFromHoldings(await readEtf('passive',undefined,symbol,undefined,false,{readOnly:true}),symbol,marketDate);
}
/** One verified diff per ETF for a full-universe audit, rather than per stock.
 * Uses the same holdings validator/corporate-action adjustment as stockResonance.
 */
export function createDecisionEtfResolver(data:any){
 const bySymbol=new Map<string,any[]>();
 for(const {fund,pair,stale,actions} of data?.decisionPairs||[]){
  if(!pair.previous)continue;
  for(const row of holdingChanges(pair,actions)){
   const list=bySymbol.get(row.id)||[];
   list.push({...row,etfCode:fund.etfCode,etfName:fund.etfName,kind:fund.kind,currentDate:pair.current.dataDate,previousDate:pair.previous.dataDate,stale:!!stale,divergent:row.sharesDelta*row.weightDelta<0});
   bySymbol.set(row.id,list);
  }
 }
 return (symbol:string,marketDate:string|null)=>{
  const funds=bySymbol.get(symbol)||[],period=funds.map(f=>f.previousDate+' → '+f.currentDate).sort((a,b)=>b.slice(-10).localeCompare(a.slice(-10))||b.localeCompare(a))[0]||null;
  return decisionEtfFromHoldings({...data,resonance:{symbol,period,funds}},symbol,marketDate);
 };
}
export function decisionEtfFromHoldings(data:any,symbol:string,marketDate:string|null){
 const r=data?.resonance?.symbol===symbol?data.resonance:stockResonance(symbol,data?.decisionPairs||[]);
 if(!r?.period||!data?.coverage.total)return null;
 const [previousDate,currentDate]=r.period.split(' → '),sources=new Map(data.allFunds.map((f:any)=>[f.etfCode,f.source]));
 const funds=r.funds.filter((f:any)=>f.comparable&&f.previousDate===previousDate&&f.currentDate===currentDate).map((f:any)=>({etfCode:f.etfCode,etfName:data.allFunds.find((fund:any)=>fund.etfCode===f.etfCode)?.etfName||f.etfName||null,kind:f.kind,currentDate:f.currentDate,previousDate:f.previousDate,sharesDelta:f.sharesDelta,weightDelta:f.weightDelta,direction:f.direction,adjustmentStatus:f.adjustmentStatus,comparable:f.comparable,stale:f.stale,source:sources.get(f.etfCode)||null}));
 const stale=!!marketDate&&currentDate<marketDate,ratio=Math.min(1,data.coverage.total/ETF_PRIORITY_CODES.length)*(r.funds.length?funds.length/r.funds.length:1);
 return {symbol,previousDate,currentDate,coverage:data.coverage.total,funds,stale,validation:{valid:true,complete:ratio===1&&!stale,ratio:stale?ratio*.5:ratio,publicationFailed:false}};
}

/** Keep verified period comparisons when available, otherwise read one current
 * issuer disclosure and report a holding without inferring a holding change. */
export async function readStockEtfEvidence(symbol:string,market:'上市'|'上櫃',date:string){
 const storage=await readEtf('passive',undefined,symbol,undefined,false,{readOnly:true}).catch(()=>undefined);
 const comparison=storage?decisionEtfFromHoldings(storage,symbol,date):null;
 if(comparison?.funds.length)return {etfDecisionFlow:comparison};
 const fund=market==='上市'?{kind:'passive',code:'0050'}:{kind:'active',code:'00981A'};
 const coverage={comparisonStatus:storage===undefined?'unavailable':storage===null?'no-universe':
  storage.coverage.validatedPairs===0?'no-pair':storage.coverage.total===0?'not-eligible':
  storage.resonance?.funds.length?'not-comparable':'not-held',
  validatedPairs:storage?.coverage.validatedPairs??null,eligiblePairs:storage?.coverage.total??null,
  matchingFunds:storage?.resonance?.funds.length??null};
 const report=await officialEtfRead(fund.kind,fund.code,false,true).catch(()=>null),current=report?.current;
 const row=current?.rows.find((r:any)=>r.id===symbol);
 if(!current)return {etfDecisionFlow:comparison,etfHoldings:[],etfHoldingCoverage:coverage};
 const holding=row?{etfCode:fund.code,etfName:report.fund.etfName,date:current.dataDate,shares:row.shares,weight:row.weight,source:current.source}:null;
 return {etfDecisionFlow:comparison,etfHoldings:holding?[holding]:[],etfHoldingCoverage:{...coverage,etfCode:fund.code,date:current.dataDate}};
}
