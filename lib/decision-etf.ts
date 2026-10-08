import {readEtf} from './etf-holdings';
import {stockResonance} from './etf-model';
import {ETF_PRIORITY_CODES} from './etf-production-universe';

/** Read existing verified D1 holdings only. No provider fetch/backfill on stock click. */
export async function readDecisionEtf(symbol:string,marketDate:string|null){
 return decisionEtfFromHoldings(await readEtf('passive',undefined,symbol),symbol,marketDate);
}
export function decisionEtfFromHoldings(data:any,symbol:string,marketDate:string|null){
 const r=data?.resonance?.symbol===symbol?data.resonance:stockResonance(symbol,data?.decisionPairs||[]);
 if(!r?.period||!data?.coverage.total)return null;
 const [previousDate,currentDate]=r.period.split(' → '),sources=new Map(data.allFunds.map((f:any)=>[f.etfCode,f.source]));
 const funds=r.funds.filter((f:any)=>f.comparable&&f.previousDate===previousDate&&f.currentDate===currentDate).map((f:any)=>({etfCode:f.etfCode,kind:f.kind,currentDate:f.currentDate,previousDate:f.previousDate,sharesDelta:f.sharesDelta,weightDelta:f.weightDelta,direction:f.direction,adjustmentStatus:f.adjustmentStatus,comparable:f.comparable,stale:f.stale,source:sources.get(f.etfCode)||null}));
 const stale=!!marketDate&&currentDate<marketDate,ratio=Math.min(1,data.coverage.total/ETF_PRIORITY_CODES.length)*(r.funds.length?funds.length/r.funds.length:1);
 return {symbol,previousDate,currentDate,coverage:data.coverage.total,funds,stale,validation:{valid:true,complete:ratio===1&&!stale,ratio:stale?ratio*.5:ratio,publicationFailed:false}};
}
