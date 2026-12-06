import evidence from './data/official-business-evidence.json';
import {officialPublicRead} from './official-public-read';
import {lastMarketGood,rememberMarketGood} from './market-last-good';
const decode=(value:string)=>value.replace(/<br\s*\/?\s*>/gi,'\n').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&quot;/gi,'"').replace(/&#(?:x([0-9a-f]+)|(\d+));/gi,(_,h,d)=>String.fromCodePoint(parseInt(h||d,h?16:10))).replace(/[ \t\r]+/g,' ').replace(/\n\s+/g,'\n').trim();
export function parseCompanyBusiness(html:string,symbol:string,market:string,source:string){
 const fields=new Map<string,string>();for(const row of html.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>\s*<td\b[^>]*>([\s\S]*?)<\/td>/gi))fields.set(decode(row[1]).replace(/\s/g,''),decode(row[2]));
 if(fields.get('股票代號')!==symbol&&fields.get('公司代號')!==symbol)throw Error('OFFICIAL_BUSINESS_IDENTITY_MISMATCH');
 if(market==='上市'&&html.includes('(上櫃公司)')||market==='上櫃'&&html.includes('(上市公司)'))throw Error('OFFICIAL_BUSINESS_MARKET_MISMATCH');
 const mainBusiness=fields.get('主要經營業務')||fields.get('主要營業項目');if(!mainBusiness||mainBusiness.length<2||mainBusiness.length>12000)throw Error('OFFICIAL_BUSINESS_NOT_DISCLOSED');
 return {symbol,market,mainBusiness,source,sourceUrl:source,fetchedAt:new Date().toISOString(),disclosureDate:null};
}
const memo=new Map<string,{at:number;task:Promise<any>}>();
/** One viewed company, cached across visits. Never fan out across the universe. */
export function officialCompanyBusiness(symbol:string,market:string){
 if(!/^[1-9]\d{3}$/.test(symbol)||!['上市','上櫃'].includes(market))throw Error('OFFICIAL_BUSINESS_IDENTITY_INVALID');
 const key='company-business:'+(market==='上市'?'TWSE':'TPEx')+':'+symbol,hit=memo.get(key);if(hit&&Date.now()-hit.at<86400000)return hit.task;
 const source='https://mopsov.twse.com.tw/mops/web/ajax_t05st03?'+new URLSearchParams({encodeURIComponent:'1',step:'1',firstin:'1',off:'1',TYPEK:'all',co_id:symbol});
 const task=(async()=>{try{const html=await officialPublicRead(source,'html',4000),value=parseCompanyBusiness(html,symbol,market,source),sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(html))),v=>v.toString(16).padStart(2,'0')).join('');const result={...value,sha256};await rememberMarketGood(key,result);return result;}catch(e){const retained=await lastMarketGood(key,v=>{const p=v as any;if(p?.symbol!==symbol||p?.market!==market||!p.mainBusiness||!p.source)throw Error('BUSINESS_CACHE_INVALID');return p;});if(retained)return {...retained.value,stale:true,fallbackUsed:true};const saved=evidence.find(r=>r.symbol===symbol&&r.market===market);if(saved)return {...saved,stale:true,fallbackUsed:true};memo.delete(key);throw e;}})();
 memo.set(key,{at:Date.now(),task});while(memo.size>128)memo.delete(memo.keys().next().value!);return task;
}
