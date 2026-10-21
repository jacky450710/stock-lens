// Official, bounded daily institutional adapter for the next dataset job.
// No persistence/cron is activated by importing this module.
import {parseTwseT86} from '../../lib/institutional';
import {checkDate} from './twse';
import {boundedText,HttpError} from './format';
export function validateInstitutionalDay(payload:any,date:string){
 if(typeof payload?.stat==='string'&&/很抱歉|沒有符合條件|查無資料|尚無資料/.test(payload.stat)&&!payload.data?.length)throw new HttpError(503,'T86_NOT_YET_PUBLISHED');
 if(payload?.stat!=='OK'||payload?.date!==date.replaceAll('-','')||!Array.isArray(payload.data)||payload.data.length<500||payload.data.length>2000)throw new HttpError(422,'T86_DATE_OR_COUNT_INVALID');
 const required=['證券代號','證券名稱','外陸資買賣超股數(不含外資自營商)','投信買賣超股數','自營商買賣超股數','三大法人買賣超股數'];
 if(!Array.isArray(payload.fields)||required.some(f=>!payload.fields.includes(f)))throw new HttpError(422,'T86_COLUMNS_CHANGED');
 const groups=[['外陸資買進股數(不含外資自營商)','外陸資賣出股數(不含外資自營商)','外陸資買賣超股數(不含外資自營商)'],['外資自營商買進股數','外資自營商賣出股數','外資自營商買賣超股數'],['投信買進股數','投信賣出股數','投信買賣超股數'],['自營商買進股數(自行買賣)','自營商賣出股數(自行買賣)','自營商買賣超股數(自行買賣)'],['自營商買進股數(避險)','自營商賣出股數(避險)','自營商買賣超股數(避險)']];
 if(groups.flat().some(f=>!payload.fields.includes(f)))throw new HttpError(422,'T86_COLUMNS_CHANGED');
 for(const row of payload.data){if(!/^\d{4,6}$/.test(String(row[payload.fields.indexOf('證券代號')]).trim()))continue;
  const n=(field:string)=>{const value=String(row[payload.fields.indexOf(field)]??'').replaceAll(',','').trim();if(!/^-?\d+$/.test(value)||!Number.isSafeInteger(Number(value)))throw new HttpError(422,'T86_MISSING_NOT_ZERO');return Number(value);};
  for(const [buy,sell,net] of groups)if(n(buy)<0||n(sell)<0||n(buy)-n(sell)!==n(net))throw new HttpError(422,'T86_ACCOUNTING_OR_IDENTITY_INVALID');
  if(n(groups[3][2])+n(groups[4][2])!==n('自營商買賣超股數'))throw new HttpError(422,'T86_ACCOUNTING_OR_IDENTITY_INVALID');
 }
 const rows=parseTwseT86(payload),seen=new Set<string>();
 for(const row of rows){if(seen.has(row.id)||row.date!==date||row.market!=='上市'||![row.foreign,row.trust,row.dealer,row.total].every(Number.isSafeInteger)||row.foreign+row.trust+row.dealer!==row.total)throw new HttpError(422,'T86_ACCOUNTING_OR_IDENTITY_INVALID');seen.add(row.id);}
 const scoped=payload.data.filter((r:any[])=>/^\d{4,6}$/.test(String(r[payload.fields.indexOf('證券代號')]).trim()));if(rows.length!==scoped.length)throw new HttpError(422,'T86_MISSING_NOT_ZERO');
 return {date,market:'TWSE',unit:'shares',rows,completeness:'partial',sourceRecordCount:payload.data.length};
}
export async function fetchInstitutionalDay(date:string,request:typeof fetch=fetch){
 checkDate(date);const url='https://www.twse.com.tw/rwd/zh/fund/T86?'+new URLSearchParams({date:date.replaceAll('-',''),selectType:'ALLBUT0999',response:'json'});
 let r:Response|undefined;
 try{r=await request(url,{redirect:'manual',headers:{accept:'application/json'},signal:AbortSignal.timeout(5000)});
  if(!r.ok)throw new HttpError(502,'T86_HTTP_'+r.status);
  if(!/application\/json/i.test(r.headers.get('content-type')||''))throw new HttpError(422,'T86_CONTENT_TYPE_INVALID');
  let payload;try{payload=JSON.parse(await boundedText(r.body));}catch(e){if(e instanceof HttpError)throw e;throw new HttpError(422,'T86_JSON_INVALID');}
  return validateInstitutionalDay(payload,date);
 }catch(e){if(e instanceof DOMException&&['TimeoutError','AbortError'].includes(e.name))throw new HttpError(504,'T86_TIMEOUT');if(e instanceof TypeError)throw new HttpError(502,'T86_NETWORK_ERROR');throw e;}
 finally{await r?.body?.cancel().catch(()=>{});}
}
