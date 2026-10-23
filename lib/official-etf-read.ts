import {readUniverse,normalizeMaster} from './etf-universe';
import bootstrap from './data/etf-universe-official.json';
import {fetchIssuerReports} from './etf-issuers';
import {isHotEtf} from './etf-production-universe';
const cached=new Map<string,{at:number;task:Promise<any>}>();
/** Current issuer disclosure is useful independently of a verified historical comparison pair. */
export async function officialEtfRead(kind:string,selected?:string){
 const saved=await readUniverse(),masters=saved.length?saved:normalizeMaster(bootstrap.data,'TWSE',bootstrap.source,bootstrap.fetchedAt,new Set(bootstrap.activeCodes),new Set(bootstrap.passiveCodes));const funds=masters.filter(f=>isHotEtf(f.etfCode)&&f.kind===kind);const fund=funds.find(f=>f.etfCode===selected)||(!selected?funds[0]:null);if(!fund)return {status:'unavailable',errorCode:'ETF_VERIFIED_UNIVERSE_OR_FUND_MISSING',persisted:false};
 const hit=cached.get(fund.etfCode);if(hit&&Date.now()-hit.at<900000)return hit.task;
 const task=fetchIssuerReports(fund,false,undefined,{readOnly:true}).then(result=>{const current=result.reports.sort((a,b)=>b.dataDate.localeCompare(a.dataDate))[0]||null;console.info(JSON.stringify({event:'official_etf_read',etf:fund.etfCode,status:current?'verified':'unavailable',date:current?.dataDate||null,count:current?.rows.length||0,attempts:result.attempts.map(a=>({httpStatus:a.httpStatus,reason:a.reason})),persisted:false}));return {status:current?'verified':'unavailable',fund,current,attempts:result.attempts,comparisonStatus:'PREVIOUS_VERIFIED_HOLDINGS_AND_CORPORATE_ACTIONS_REQUIRED',canRank:false,persisted:false};});if(cached.size>=10)cached.delete(cached.keys().next().value!);cached.set(fund.etfCode,{at:Date.now(),task});return task;
}
