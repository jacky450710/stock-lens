// Reused from PR #9, with import location adjusted for the independent service.
import {parseTpexDaily} from '../../../lib/market-daily';

/** Official TPEx CSV resource linked by government dataset 11371.
 * Dates come from each disclosed row, never the request's wall-clock date.
 */
export function tpexCsvRecords(text:string){
 const records:string[][]=[];let row:string[]=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
  else if(c===','&&!quoted){row.push(cell);cell='';}
  else if((c==='\n'||c==='\r')&&!quoted){row.push(cell);if(row.some(v=>v.trim()))records.push(row);row=[];cell='';if(c==='\r'&&text[i+1]==='\n')i++;}
  else cell+=c;
 }
 if(quoted)throw Error('TPEX_CSV_UNTERMINATED_QUOTE');
 if(cell||row.length){row.push(cell);records.push(row);}
 return records;
}
export function parseTpexPublishedCsv(text:string){
 const records=tpexCsvRecords(text);
 const headerIndex=records.findIndex(r=>r.some(v=>v.replace(/^\uFEFF/,'').trim()==='資料日期')&&r.some(v=>['代號','證券代號'].includes(v.trim())));
 if(headerIndex<0)throw Error('TPEX_CSV_FIELDS_UNVERIFIED');
 const headers=records[headerIndex].map(v=>v.replace(/^\uFEFF/,'').trim());
 const aliases:Record<string,string>={'代號':'Code','證券代號':'Code','名稱':'Name','證券名稱':'Name','資料日期':'Date','收盤':'Close','收盤價':'Close','開盤':'Open','開盤價':'Open','最高':'High','最高價':'High','最低':'Low','最低價':'Low','成交股數':'TradingShares','成交金額':'TransactionAmount','漲跌':'Change'};
 for(const field of ['Date','Code','Close','Open','High','Low','TradingShares'])if(!headers.some(h=>aliases[h]===field))throw Error('TPEX_CSV_FIELDS_UNVERIFIED');
 return parseTpexDaily(records.slice(headerIndex+1).filter(r=>r.length>=headers.length).map(r=>Object.fromEntries(headers.map((h,i)=>[aliases[h]||h,r[i].trim()]))));
}
