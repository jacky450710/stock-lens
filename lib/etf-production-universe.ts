import {holdingChanges,validatePair} from './etf-model';
import type {EtfMaster,HoldingsPair,ActionCoverage} from './etf-model';
// Fetch priority is not an eligibility whitelist. Any verified complete pair can qualify.
export const ETF_PRIORITY_CODES=['0050','0056','00878','00919','006208','00713','00929','00980A','00981A','00982A'] as const;
export function etfPriority(code:string){const index=(ETF_PRIORITY_CODES as readonly string[]).indexOf(code);return index<0?ETF_PRIORITY_CODES.length:index}
export function productionEtfGate(fund:EtfMaster,pair:HoldingsPair|null,health?:{completeness?:string;reason?:string|null;checked_at?:string},actions:Record<string,ActionCoverage>={}){
 if(!pair)return {pass:false,reason:'CURRENT_FULL_HOLDINGS_MISSING'};
 if(!pair.previous)return {pass:false,reason:'PREVIOUS_FULL_HOLDINGS_MISSING'};
 try{
  validatePair(pair);if(pair.etfCode!==fund.etfCode||fund.status!=='listed')throw Error('ETF_IDENTITY_OR_LISTING_INVALID');
  // A failed refresh pauses the fund, without deleting either trusted report. A newer verified publication restores it.
  const newerCheck=health&&Date.parse(health.checked_at||'')>=Date.parse(pair.current.fetchedAt);
  if(newerCheck&&(health.completeness!=='complete'||health.reason))return {pass:false,reason:health.reason==='ETF_TODAY_NOT_PUBLISHED_OR_NOT_FETCHED'?'CURRENT_DISCLOSURE_PENDING':'CURRENT_FETCH_OR_VALIDATION_FAILED'};
  const changes=holdingChanges(pair,actions);
  if(!changes.length||changes.some(r=>r.comparable===false||!Number.isFinite(r.sharesDelta)||!Number.isFinite(r.weightDelta)))return {pass:false,reason:'HOLDINGS_DIFF_NOT_COMPARABLE'};
  return {pass:true,reason:null};
 }catch(e){return {pass:false,reason:e instanceof Error?e.message:'HOLDINGS_PAIR_INVALID'}};
}
