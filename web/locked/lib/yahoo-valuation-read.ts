import {parseYahooFundamentals} from './yahoo-fundamentals';
/** Anonymous server-side Yahoo session; never a member cookie or frontend key. */
let session:{cookie:string;crumb:string;at:number}|null=null,blockedUntil=0;const cache=new Map<string,{at:number;task:Promise<any>}>();
async function read(url:string,cookie?:string){const r=await fetch(url,{redirect:'manual',headers:{Accept:'application/json,text/plain,*/*',...(cookie?{Cookie:cookie}:{})},signal:AbortSignal.timeout(1800)});if(r.status===429){blockedUntil=Date.now()+3600000;await r.body?.cancel();throw Error('YAHOO_VALUATION_RATE_LIMITED');}return r;}
async function credentials(){if(session&&Date.now()-session.at<3600000)return session;const r=await read('https://fc.yahoo.com/'),headers=r.headers as Headers&{getSetCookie?:()=>string[]},cookies=headers.getSetCookie?.()||[headers.get('set-cookie')||''];await r.body?.cancel();const cookie=cookies.map(s=>s.split(';')[0]).filter(s=>/^(?:A1|A1S|A3|GUC)=/.test(s)).join('; ');if(!cookie)throw Error('YAHOO_VALUATION_COOKIE_UNAVAILABLE');const response=await read('https://query1.finance.yahoo.com/v1/test/getcrumb',cookie),crumb=(await response.text()).trim();if(!response.ok||! /^[a-z0-9._~+/=\-]{5,128}$/i.test(crumb))throw Error('YAHOO_VALUATION_CRUMB_UNAVAILABLE');return session={cookie,crumb,at:Date.now()};}
export function yahooValuation(symbol:string,market:string){if(!/^[1-9]\d{3}$/.test(symbol)||!['上市','上櫃'].includes(market))throw Error('YAHOO_VALUATION_IDENTITY_INVALID');if(Date.now()<blockedUntil)return Promise.reject(Error('YAHOO_VALUATION_COOLDOWN'));const key=market+':'+symbol,hit=cache.get(key);if(hit&&Date.now()-hit.at<1800000)return hit.task;
 const task=(async()=>{try{const auth=await credentials(),url=new URL('https://query1.finance.yahoo.com/v10/finance/quoteSummary/'+symbol+(market==='上櫃'?'.TWO':'.TW'));url.search=new URLSearchParams({modules:'price,summaryDetail,defaultKeyStatistics,financialData',formatted:'false',crumb:auth.crumb}).toString();const r=await read(url.toString(),auth.cookie);if(!r.ok)throw Error('YAHOO_VALUATION_HTTP_'+r.status);const text=await r.text();if(text.length>300000)throw Error('YAHOO_VALUATION_BYTE_LIMIT');return parseYahooFundamentals(JSON.parse(text),symbol,market);}catch(e){cache.delete(key);blockedUntil=Math.max(blockedUntil,Date.now()+60000);throw e;}})();cache.set(key,{at:Date.now(),task});while(cache.size>32)cache.delete(cache.keys().next().value!);return task;
}

const reports=new Map<string,{at:number;task:Promise<any>}>();
export function yahooQuarterlyIncome(symbol:string,market:string){
 if(!/^[1-9]\d{3}$/.test(symbol)||!['上市','上櫃'].includes(market))return Promise.reject(Error('YAHOO_FINANCIAL_IDENTITY_INVALID'));
 const ticker=symbol+(market==='上櫃'?'.TWO':'.TW'),hit=reports.get(ticker);
 if(hit&&Date.now()-hit.at<30*60_000)return hit.task;
 if(Date.now()<blockedUntil)return Promise.reject(Error('YAHOO_VALUATION_COOLDOWN'));
 const task=(async()=>{
  const auth=await credentials();
  const url=new URL('https://query1.finance.yahoo.com/v10/finance/quoteSummary/'+ticker);
  url.search=new URLSearchParams({modules:'price,incomeStatementHistoryQuarterly',formatted:'false',crumb:auth.crumb}).toString();
  const response=await read(url.toString(),auth.cookie);
  if(!response.ok){await response.body?.cancel();throw Error('YAHOO_FINANCIAL_HTTP_'+response.status);}
  const payload=await response.json(),result=payload.quoteSummary?.result?.[0];
  if(result?.price?.symbol!==ticker||!Array.isArray(result.incomeStatementHistoryQuarterly?.incomeStatementHistory))throw Error('YAHOO_FINANCIAL_DATA_UNAVAILABLE');
  return result;
 })().catch(error=>{blockedUntil=Math.max(blockedUntil,Date.now()+60_000);throw error;});
 reports.set(ticker,{at:Date.now(),task});
 if(reports.size>32)reports.delete(reports.keys().next().value!);
 return task;
}
