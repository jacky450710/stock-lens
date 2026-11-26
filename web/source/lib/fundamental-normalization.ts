import {decodeStockName} from './stock-display';
import {numberOrNull,validDate,latestCompletedDate} from './data-integrity';

/** Dates are disclosure evidence, never the time a provider was fetched. */
export function disclosureDate(value:unknown):string|null {
 const s=String(value??'').trim().replace(/年|月/g,'/').replace(/日$/,''),parts=s.match(/^(\d{3,4})[/-](\d{1,2})[/-](\d{1,2})$/);
 let date='';
 if(parts){const year=Number(parts[1])+(parts[1].length===3?1911:0);date=`${year}-${parts[2].padStart(2,'0')}-${parts[3].padStart(2,'0')}`;}
 else if(/^\d{7,8}$/.test(s)){const n=s.length-4;date=`${Number(s.slice(0,n))+(n===3?1911:0)}-${s.slice(n,n+2)}-${s.slice(n+2)}`;}
 return validDate(date)?date:null;
}
export function parseDatedValuations(payload:any,requestedDate:string){
 const date=disclosureDate(payload?.date);
 if(!date||date!==requestedDate||date>latestCompletedDate())throw Error('OFFICIAL_VALUATION_DATE_MISMATCH');
 const fields=payload.fields,rows=payload.data;
 if(!Array.isArray(fields)||!Array.isArray(rows))throw Error('OFFICIAL_VALUATION_SCHEMA');
 const index=fields.findIndex((s:string)=>s==='證券代號');
 if(index<0||!fields.some((s:string)=>s==='本益比'))throw Error('OFFICIAL_VALUATION_FIELDS');
 return rows.filter((r:any[])=>/^\d{4,6}$/.test(String(r[index]))).map((r:any[])=>({...Object.fromEntries(fields.map((f:string,i:number)=>[f,r[i]])),Code:String(r[index]),Date:date}));
}
export function verifiedEps(value:any){
 const metric=value?.epsMetric,number=numberOrNull(metric?.value);
 // An unlabeled quarter is not TTM EPS; do not reverse-engineer EPS from PE.
 const date=disclosureDate(metric?.dataDate);
 if(number===null||!metric?.source||!date||date>latestCompletedDate()||!/^\d{4}-(?:Q[1-4]|FY|TTM)$/.test(String(metric.period))||metric.validation?.valid===false)return null;
 return {...metric,value:number,dataDate:date};
}
export function epsComparableToPe(value:any,eps:any){return !!eps&&value?.pe?.epsPeriod===eps.period;}
export function hydrateValuation(value:any,tradeDate:string){
 if(!value||!validDate(tradeDate)||tradeDate>latestCompletedDate())return null;
 const out:any={};
 for(const name of ['pe','pb','yield']){const m=value[name],n=numberOrNull(m?.value),date=disclosureDate(m?.dataDate)||tradeDate;
  out[name]=n!==null&&n>=0&&(name==='yield'?n<=100:n>0)&&m?.source&&date<=latestCompletedDate()&&m.validation?.valid!==false?{...m,value:n,dataDate:date}:{...m,value:null};
 }
 const eps=verifiedEps(value);if(eps){out.epsMetric=eps;if(epsComparableToPe(value,eps)){out.eps=eps.value;if(eps.value<=0)out.pe={...out.pe,value:null,notApplicable:true,errorReason:'EPS_NON_POSITIVE'};}}
 return ['pe','pb','yield'].some(k=>out[k].value!==null)||eps?out:null;
}
export function officialValuationMetrics(row:any,source:string){
 const date=disclosureDate(row.Date||row.date||row['日期']||row['資料日期']);if(!date)return null;
 const metric=(keys:string[])=>{
  const key=keys.find(k=>row[k]!=null&&String(row[k]).trim()!=='')??keys.find(k=>Object.hasOwn(row,k));
  const raw=key?row[key]:undefined;
  const reportedEmpty=key!==undefined && (raw===null || /^(?:\s*|[-—－]+|N\/A)$/i.test(String(raw).trim()));
  return {field:{value:raw,source,dataDate:date},reportedEmpty};
 };
 const pe=metric(['PEratio','PriceEarningRatio','PER','本益比']);
 const pb=metric(['PBratio','PriceBookRatio','PBR','股價淨值比']);
 const dividend=metric(['DividendYield','YieldRatio','dividend_yield','殖利率(%)','殖利率']);
 const value=hydrateValuation({pe:pe.field,pb:pb.field,yield:dividend.field},date);
 if(!value)return null;
 if(pe.reportedEmpty||numberOrNull(pe.field.value)===0)value.pe.notApplicable=true;
 if(dividend.reportedEmpty)value.yield.value=0;
 return value;
}
export function normalizedCompanyProfile(row:any,symbol:string,market:string,source:string){
 const business=String(row.mainBusiness||row.business||row['主要經營業務']||row['主要營業項目']||row.BusinessScope||'').trim();
 const sourceUrl=/^(TWSE|TPEx)\b/.test(source)?market==='上櫃'?'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O':'https://openapi.twse.com.tw/v1/opendata/t187ap03_L':row.sourceUrl||null;
 return {...row,symbol,market,name:decodeStockName(row.name||row['公司名稱']||row['公司簡稱']||row.CompanyName),mainBusiness:business,business,description:business,operatingFocus:business,source,sourceUrl,dataDate:disclosureDate(row.dataDate||row['出表日期']||row.Date)};
}
