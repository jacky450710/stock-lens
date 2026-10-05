import { parseTpexDaily } from './market-daily';
import { parseTpex } from './institutional';
import { marketSourceProxy } from './market-source-proxy';
import { taipeiTradingCandidates } from './latest-trading-day';

const pending = new Map<string, Promise<any>>();
// A blocked host is retried next minute, not once for every historical date.
const blocked = new Map<string, number>();
export async function officialJSON(url: string, proxy?: Record<string, string>) {
  const key=url+JSON.stringify(proxy||{});
  if(pending.has(key)) return pending.get(key)!;
  const task=(async()=>{
    const endpoint=new URL(url),errors:string[]=[],sourceKey=endpoint.hostname+endpoint.pathname;
    if(Math.max(blocked.get(endpoint.hostname)||0,blocked.get(sourceKey)||0)>Date.now()) errors.push(`${endpoint.hostname}: host retry deferred`);
    else try {
      const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(6000),headers:{
        Accept:'application/json,text/plain,*/*','Accept-Language':'zh-TW,zh;q=0.9',
        'User-Agent':'Mozilla/5.0 (compatible; StockLens/1.0)',Referer:endpoint.origin+'/'}});
      if(!response.ok){if([403,429,503].includes(response.status))blocked.set(response.status===429?endpoint.hostname:sourceKey,Date.now()+60_000);throw Error(`HTTP_${response.status}`)}
      return await response.json();
    } catch(error){errors.push(`${endpoint.hostname}${endpoint.pathname}: ${error instanceof Error?error.message:'SOURCE_FAILED'}`)}
    if(proxy)try{return await marketSourceProxy(proxy,6000)}catch(error){errors.push(`official proxy: ${error instanceof Error?error.message:'PROXY_FAILED'}`)}
    throw Error(errors.join('; '));
  })().finally(()=>pending.delete(key));
  pending.set(key,task);return task;
}

export function tpexNoData(payload:any,date:string) {
  const actual=String(payload?.date||'').replaceAll('/','').replaceAll('-','');
  return payload?.stat==='ok' && actual===date && Array.isArray(payload.tables)
    && payload.tables.some((t:any)=>Array.isArray(t.fields)&&t.fields.includes('代號'))
    && payload.tables.filter((t:any)=>Array.isArray(t.fields)).every((t:any)=>Array.isArray(t.data)&&t.data.length===0&&Number(t.totalCount)===0);
}
// Historical requests must not redownload the latest OpenAPI for every date.
// Latest OpenAPI is tried after a dated report only for the newest candidate.
export async function officialTpexRows(kind:'prices'|'institutional',date:string) {
  const iso=`${date.slice(0,4)}-${date.slice(4,6)}-${date.slice(6,8)}`;
  const proxyKind=kind==='prices'?'tpex-prices':'tpex-institutional';
  const report=kind==='prices'?'afterTrading/dailyQuotes':'insti/dailyTrade';
  const latest=kind==='prices'?'tpex_mainboard_daily_close_quotes':'tpex_3insti_daily_trading';
  const endpoints:Array<[string,Record<string,string>]>=[
    [`https://www.tpex.org.tw/www/zh-tw/${report}?date=${iso.replaceAll('-','/')}&response=json${kind==='prices'?'&id=':'&type=Daily'}`,{kind:proxyKind,date:iso}],
  ];
  if(iso===taipeiTradingCandidates(10)[0])endpoints.push([`https://www.tpex.org.tw/openapi/v1/${latest}`,{kind:proxyKind}]);
  const errors:string[]=[];
  for(const [url,proxy] of endpoints)try{
    const payload=await officialJSON(url,proxy);
    if(tpexNoData(payload,date))return [];
    const rows:any[]=kind==='prices'?parseTpexDaily(payload):parseTpex(payload);
    if(rows.length>100 && rows.every(r=>(r.tradeDate||r.date)===iso))return rows;
    throw Error(`TPEx ${kind}: incomplete or actual date differs from ${iso}`);
  }catch(error){errors.push(error instanceof Error?error.message:'TPEX_FAILED')}
  throw Error(errors.join('; '));
}
