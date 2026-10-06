import {env} from 'cloudflare:workers';
import {requestMarketJSON} from './upstream-data';
import {marketSourceProxy} from './market-source-proxy';
export async function institutionalSource(market:'TWSE'|'TPEx',date:string){
 const url=new URL(market==='TWSE'?'https://www.twse.com.tw/rwd/zh/fund/T86':'https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade');
 url.search=new URLSearchParams(market==='TWSE'?{date:date.replaceAll('-',''),response:'json',selectType:'ALLBUT0999'}:{date:date.replaceAll('-','/'),type:'Daily',response:'json'}).toString();
 try{return await requestMarketJSON(url,{symbol:'market',market},{Accept:'application/json','User-Agent':'Mozilla/5.0 StockLensV2/2.0',Referer:url.origin+'/'})}
 catch(e){if(!(env as any).MARKET_PROXY_ENDPOINT)throw e;return marketSourceProxy({kind:market==='TWSE'?'t86':'tpex-institutional',date:market==='TWSE'?date.replaceAll('-',''):date})}
}
