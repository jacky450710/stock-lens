import {publishedTpexCsv,publishedTpexInstitutional} from './tpex-official-published';
import {fetchOfficialJson} from './official-fetch';
import {env} from 'cloudflare:workers';
import {marketSourceProxy} from './market-source-proxy';
import {boundedText} from './premium-batch-writer';
export async function institutionalSource(market:'TWSE'|'TPEx',date:string){
 const url=new URL(market==='TWSE'?'https://www.twse.com.tw/rwd/zh/fund/T86':'https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade');
 url.search=new URLSearchParams(market==='TWSE'?{date:date.replaceAll('-',''),response:'json',selectType:'ALLBUT0999'}:{date:date.replaceAll('-','/'),type:'Daily',sect:'EW',id:'',response:'json'}).toString();
 try{const r=await fetchOfficialJson(url.toString(),{headers:{Accept:'application/json','User-Agent':'Mozilla/5.0 StockLensV2/2.0',Referer:url.origin+'/'},redirect:'manual',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error(`${market}_HISTORY_HTTP_${r.status}`);return JSON.parse(await boundedText(r,2_000_000))}
 catch(e){if(market==='TPEx'&&e instanceof Error&&e.message==='OFFICIAL_REDIRECT_ERROR_PAGE')return publishedTpexInstitutional(await publishedTpexCsv('institutional'),date);if(!(env as any).MARKET_PROXY_ENDPOINT)throw e;return marketSourceProxy({kind:market==='TWSE'?'t86':'tpex-institutional',date:market==='TWSE'?date.replaceAll('-',''):date})}
}
