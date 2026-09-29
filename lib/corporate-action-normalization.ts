import type {DailyRecord} from './canonical-daily';

// Dated TWSE TWTB7U notice. These are source records, not factors inferred
// from a gap in the chart. Add later notices here only after verification.
const verifiedNotices=[{
 symbol:'6949',date:'2026-09-07',haltStart:'2026-08-27',kind:'PAR_VALUE_CHANGE' as const,
 oldPar:10,newPar:0.5,exchangeRatio:20,
 source:'TWSE TWTB7U 6949 115/08/27 stop; 115/09/07 resume; 10 → 0.5',
 sourceUrl:'https://www.twse.com.tw/exchangeReport/TWTB7U',
}];

/** Convert a verified notice and the final *traded* close into an action record. */
export function normalizeCorporateActions(symbol:string,raw:DailyRecord[],dividends:unknown[]){
 const actions=[...dividends],unsupported:{date:string;kind:string;reason:string}[]=[];
 for(const notice of verifiedNotices.filter(n=>n.symbol===symbol)){
  if(!raw.some(b=>b.date===notice.date))continue;
  const before=raw.filter(b=>b.date<notice.haltStart&&b.volume>0).at(-1);
  const valid=before&&notice.oldPar/notice.newPar===notice.exchangeRatio;
  if(!valid){unsupported.push({date:notice.date,kind:notice.kind,reason:'NO_VERIFIED_PRE_HALT_CLOSE'});continue}
  actions.push({date:notice.date,kind:notice.kind,beforePrice:before.close,
   afterPrice:before.close/notice.exchangeRatio,source:notice.source,sourceUrl:notice.sourceUrl,
   lastTradedDate:before.date,haltStart:notice.haltStart});
 }
 return {actions,unsupported};
}
