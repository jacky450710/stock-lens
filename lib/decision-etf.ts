import {readEtf} from './etf-holdings';
import {ETF_PRIORITY_CODES} from './etf-production-universe';

/** Read existing verified D1 holdings only. No provider fetch/backfill on stock click. */
export async function readDecisionEtf(symbol:string,marketDate:string|null){
 const data=await readEtf('passive',undefined,symbol),r=data?.resonance;
 if(!r?.period||!data?.coverage.total)return null;
 const [previousDate,currentDate]=r.period.split(' → '),sources=new Map(data.allFunds.map(f=>[f.etfCode,f.source]));
 const funds=r.funds.filter(f=>f.comparable&&['verified-no-share-action','adjusted'].includes(f.adjustmentStatus)&&f.previousDate===previousDate&&f.currentDate===currentDate).map(f=>({etfCode:f.etfCode,kind:f.kind,currentDate:f.currentDate,previousDate:f.previousDate,sharesDelta:f.sharesDelta,weightDelta:f.weightDelta,direction:f.direction,adjustmentStatus:f.adjustmentStatus,comparable:f.comparable,stale:f.stale,source:sources.get(f.etfCode)||null}));
 const stale=!!marketDate&&currentDate<marketDate,ratio=Math.min(1,data.coverage.total/ETF_PRIORITY_CODES.length)*(r.funds.length?funds.length/r.funds.length:1);
 return {symbol,previousDate,currentDate,coverage:data.coverage.total,funds,stale,validation:{valid:true,complete:ratio===1&&!stale,ratio:stale?ratio*.5:ratio,publicationFailed:false}};
}
