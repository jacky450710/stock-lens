import {disclosureDate,officialValuationMetrics} from './fundamental-normalization';
import {latestCompletedDate} from './data-integrity';
import {fetchOfficialJson} from './official-fetch';
import {officialFundamentalsRead} from './official-public-read';

export const tpexValuationUrl='https://www.tpex.org.tw/openapi/v1/tpex_mainboard_peratio_analysis';
const dailyUrl='https://www.tpex.org.tw/www/zh-tw/afterTrading/peQryDate';

export function tpexValuationRows(raw:any,source=tpexValuationUrl,through=latestCompletedDate()){
 let rows=raw;
 if(!Array.isArray(raw)){
  const table=raw?.tables?.[0]??raw;
  const date=disclosureDate(raw?.date??table?.date);
  if(String(raw?.stat).toLowerCase()!=='ok'||!date||!Array.isArray(table?.fields)||!Array.isArray(table.data))
   throw Error('TPEX_VALUATION_SCHEMA');
  const fields=table.fields.map((s:string)=>s.replace(/\s/g,'').replace(/（/g,'(').replace(/）/g,')'));
  rows=table.data.filter(Array.isArray).map((cells:unknown[])=>({
   ...Object.fromEntries(fields.map((name:string,i:number)=>[name,cells[i]])),Date:date
  }));
 }
 const result=new Map<string,Record<string,unknown>>();
 for(const row of rows){
  const Code=String(row?.SecuritiesCompanyCode??row?.Code??row?.['股票代號']??row?.['證券代號']??row?.['代號']??'').trim();
  const Date=disclosureDate(row?.Date??row?.TradingDate??row?.['日期']);
  if(!/^[1-9]\d{3}$/.test(Code)||!Date||Date>through)continue;
  const value={...row,Code,Date,PriceEarningRatio:row.PriceEarningRatio??row['本益比(倍)']??row['本益比'],
   PriceBookRatio:row.PriceBookRatio??row['股價淨值比(倍)']??row['股價淨值比'],
   YieldRatio:row.YieldRatio??row['殖利率(%)']??row['殖利率']};
  if(!officialValuationMetrics(value,source))continue;
  if(result.has(Code))throw Error('OFFICIAL_VALUATION_DUPLICATE');
  result.set(Code,value);
 }
 if(!result.size)throw Error('OFFICIAL_VALUATION_TABLE_EMPTY');
 return [...result.values()];
}

export async function loadTpexValuations(read=officialFundamentalsRead,transport?:typeof fetch){
 const date=latestCompletedDate();
 try{
  return {rows:tpexValuationRows(await read(tpexValuationUrl),tpexValuationUrl,date),source:tpexValuationUrl};
 }catch(error){
  if(/HTTP_(401|403|429)$/.test((error as Error).message))throw error;
 }
 const response=await fetchOfficialJson(dailyUrl,{
  method:'POST',body:new URLSearchParams({date:date.replaceAll('-','/'),response:'json'}),
  signal:AbortSignal.timeout(4500)
 },transport);
 if(!response.ok||!response.headers.get('content-type')?.includes('json'))throw Error('TPEX_VALUATION_RESPONSE');
 const reader=response.body?.getReader();
 if(!reader)throw Error('TPEX_VALUATION_EMPTY');
 const decoder=new TextDecoder();
 let body='',size=0;
 try{
  for(;;){
   const part=await reader.read();if(part.done)break;
   if((size+=part.value.length)>2_000_000)throw Error('TPEX_VALUATION_LIMIT');
   body+=decoder.decode(part.value,{stream:true});
  }
 }finally{await reader.cancel().catch(()=>{});}
 return {rows:tpexValuationRows(JSON.parse(body+decoder.decode()),dailyUrl,date),source:dailyUrl};
}
