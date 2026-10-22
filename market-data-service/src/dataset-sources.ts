import {fetchInstitutionalDay} from './institutional-day';
import {publishedTpexCsvReport,publishedTpexPrices,publishedTpexInstitutional,TPEX_PUBLISHED_PRICE,TPEX_PUBLISHED_INSTITUTIONAL} from './adapters/tpex-official-published';
import {parseTpex} from '../../lib/institutional';
import {priceIntegrity} from '../../lib/data-integrity';
import {HttpError} from './format';
export const DATASETS=['TWSE:price','TPEx:price','TWSE:institutional','TPEx:institutional'] as const;
export type Dataset=typeof DATASETS[number];
export type DatasetInput={rows:any[];metadata:Record<string,unknown>};
/** Strict post-parser gate: a parser dropping malformed rows is not successful validation. */
export function validateTpexInstitutional(text:string,date:string):DatasetInput{
 const report=publishedTpexInstitutional(text,date),raw=report.tables[0].data;
 if(raw.length<500||raw.length>2000)throw new HttpError(422,'TPEX_INSTITUTIONAL_COUNT_INVALID');
 const seen=new Set<string>();
 for(const row of raw){
  if(seen.has(row[0]))throw new HttpError(422,'TPEX_DUPLICATE_SYMBOL');seen.add(row[0]);
  const n=row.slice(2).map((v:string)=>{const t=v.replaceAll(',','').trim();if(!/^-?\d+$/.test(t)||!Number.isSafeInteger(Number(t)))throw new HttpError(422,'TPEX_MISSING_NOT_ZERO');return Number(t);});
  for(const [b,s,d] of [[0,1,2],[3,4,5],[6,7,8],[9,10,11],[12,13,14],[15,16,17],[18,19,20]])if(n[b]<0||n[s]<0||n[b]-n[s]!==n[d])throw new HttpError(422,'TPEX_INSTITUTIONAL_ACCOUNTING_INVALID');
  if(n[0]+n[3]!==n[6]||n[1]+n[4]!==n[7]||n[2]+n[5]!==n[8]||n[12]+n[15]!==n[18]||n[13]+n[16]!==n[19]||n[14]+n[17]!==n[20]||n[8]+n[11]+n[20]!==n[21])throw new HttpError(422,'TPEX_INSTITUTIONAL_ACCOUNTING_INVALID');
 }
 const rows=parseTpex(report);if(rows.length!==raw.length||rows.some(r=>r.date!==date||r.foreign+r.trust+r.dealer!==r.total))throw new HttpError(422,'TPEX_INSTITUTIONAL_ROW_LOSS');
 return {rows,metadata:{source:TPEX_PUBLISHED_INSTITUTIONAL,sourceRecordCount:raw.length,unit:'shares',completeness:'partial'}};
}
export async function fetchDataset(dataset:Exclude<Dataset,'TWSE:price'>,date:string):Promise<DatasetInput>{
 if(dataset==='TWSE:institutional'){const r=await fetchInstitutionalDay(date);return {rows:r.rows,metadata:{source:'https://www.twse.com.tw/rwd/zh/fund/T86',sourceRecordCount:r.sourceRecordCount,unit:'shares',completeness:r.completeness}};}
 const report=await publishedTpexCsvReport(dataset==='TPEx:price'?'price':'institutional'),text=report.text;
 if(dataset==='TPEx:institutional')return validateTpexInstitutional(text,date);
 const parsed=publishedTpexPrices(text,date),rows:any[]=[],excluded:string[]=[];
 if(parsed.length<500||parsed.length>2000)throw new HttpError(422,'TPEX_PRICE_COUNT_INVALID');
 for(const row of parsed){
  if([row.open,row.high,row.low,row.close].every(v=>v===null)&&typeof row.volume==='number'&&Number.isSafeInteger(row.volume)&&row.volume>=0&&typeof row.turnoverValue==='number'&&Number.isFinite(row.turnoverValue)&&row.turnoverValue>=0){excluded.push(row.symbol);continue;}
  rows.push({...priceIntegrity(row,{market:'上櫃',tradeDate:date}),officialReference:{signedChange:row.change,undatedPreviousClose:row.previousClose,verifiedDate:null}});
 }
 if(rows.length+excluded.length!==parsed.length)throw new HttpError(422,'TPEX_PRICE_ROW_LOSS');
 return {rows,metadata:{source:report.source,session:report.session,sourceRecordCount:parsed.length,excludedUnpriced:excluded.length,volumeUnit:'shares',turnoverUnit:'TWD',completeness:'partial'}};
}
