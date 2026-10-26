import {fetchOfficialJson} from './official-fetch';
import {boundedText} from './premium-batch-writer';
import {readSnapshot,writeSnapshot} from './server-snapshot';
import {validDate} from './data-integrity';
/** A no-data daily response is not itself proof of a holiday. Confirm the
 * exchange calendar first; an ordinary session with no disclosure stays retryable. */
export async function confirmedClosedDate(date:string){
 if(!validDate(date))return false;const year=date.slice(0,4),key='official-trading-calendar:TWSE:'+year;
 let saved=(await readSnapshot<any>(key))?.data;
 if(!saved||Date.now()-saved.fetchedAt>86400000){
  const source='https://www.twse.com.tw/holidaySchedule/holidaySchedule?response=json&queryYear='+year;
  const response=await fetchOfficialJson(source,{signal:AbortSignal.timeout(8000)});if(!response.ok)throw Error('OFFICIAL_CALENDAR_HTTP_'+response.status);
  let payload:any;try{payload=JSON.parse(await boundedText(response,2_000_000));}finally{await response.body?.cancel().catch(()=>{});}if(payload.stat!=='ok'||String(payload.queryYear)!==year||!Array.isArray(payload.data))throw Error('OFFICIAL_CALENDAR_UNVERIFIED');
  const closed=payload.data.filter((r:any[])=>validDate(r[0])&&!/開始交易|最後交易/.test(String(r[1]))&&/放假|補假|無交易|紀念日/.test(String(r[1])+String(r[2]))).map((r:any[])=>r[0]);
  saved={year,closed,source,fetchedAt:Date.now()};await writeSnapshot(key,saved,null);
 }
 return saved.closed.includes(date)||[0,6].includes(new Date(date+'T00:00:00Z').getUTCDay());
}
