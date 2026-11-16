import {latestCompletedDate,validDate} from './data-integrity';
type ObjectValue=Record<string,unknown>;
const object=(v:unknown):ObjectValue=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as ObjectValue:{};
const number=(v:unknown)=>{const n=object(v).raw;return typeof n==='number'&&Number.isFinite(n)?n:null;};
/** No cookie/crumb acquisition. An authentication failure remains a source failure. */
export function parseYahooFundamentals(raw:unknown,symbol:string,market='上櫃'){
 const envelope=object(object(raw).quoteSummary),rows=envelope.result;if(envelope.error||!Array.isArray(rows)||rows.length!==1)throw Error('YAHOO_FUNDAMENTALS_ENVELOPE_INVALID');
 const r=object(rows[0]),price=object(r.price),detail=object(r.summaryDetail),stats=object(r.defaultKeyStatistics),financial=object(r.financialData),stamp=number(price.regularMarketTime);
 if(price.symbol!==symbol+(market==='上櫃'?'.TWO':'.TW')||price.currency!=='TWD'||stamp===null)throw Error('YAHOO_FUNDAMENTALS_IDENTITY_INVALID');const date=new Date(stamp*1000+8*3600000).toISOString().slice(0,10);if(!validDate(date)||date>latestCompletedDate())throw Error('YAHOO_FUNDAMENTALS_DATE_INVALID');
 const source='Yahoo QuoteSummary（供應商估值）',metric=(n:number|null,yieldMetric=false)=>({value:n!==null&&(yieldMetric?n>=0&&n<=100:n>0)?n:null,source,dataDate:date}),yieldValue=number(detail.dividendYield),quarter=number(stats.mostRecentQuarter),quarterDate=quarter===null?null:new Date(quarter*1000+8*3600000).toISOString().slice(0,10),eps=number(stats.trailingEps);
 const epsMetric=eps!==null&&quarterDate&&quarterDate<=date?{value:eps,period:quarterDate.slice(0,4)+'-TTM',periodEnd:quarterDate,dataDate:date,source,basis:'vendor-trailing-twelve-months',validation:{valid:true}}:null;
 const value={pe:metric(number(detail.trailingPE)),pb:metric(number(stats.priceToBook)),yield:metric(yieldValue===null?null:yieldValue*100,true),epsMetric,ttmEps:epsMetric?.value??null,bookValuePerShare:number(stats.bookValue),announcementDate:null,reportYearQuarter:null,revenueGrowth:number(financial.revenueGrowth),revenueGrowthBasis:'vendor-growth-ratio; not monthly revenue',limitations:['VENDOR_METRICS_NOT_OFFICIAL_FINANCIAL_STATEMENTS','MONTHLY_REVENUE_AND_FISCAL_REPORT_NOT_PROVIDED']};
 if(epsMetric){Object.assign(value.pe,{epsPeriod:epsMetric.period,epsPeriodEnd:epsMetric.periodEnd});if(epsMetric.value<=0)Object.assign(value.pe,{value:null,notApplicable:true,errorReason:'EPS_NON_POSITIVE'});}
 if([value.pe,value.pb,value.yield].every(m=>m.value===null)&&!epsMetric)throw Error('YAHOO_FUNDAMENTALS_METRICS_EMPTY');return value;
}
