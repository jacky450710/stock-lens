/** Offline experiment plan only. Not imported by any Worker or route. No network calls. */
export const BROWSER_UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const CSV={Accept:'text/csv, text/plain;q=0.9','User-Agent':'StockLens-Readonly-Diagnostic/1.0'};
const JSON_HEADERS={Accept:'application/json','User-Agent':'StockLensV2/2.0'};
export const TARGETS=Object.freeze({
 '11370':{url:'https://www.tpex.org.tw/web/stock/aftertrading/DAILY_CLOSE_quotes/stk_quote_result.php?l=zh-tw&o=data',headers:CSV,provenance:'existing diagnostic candidate; current government download mapping NOT_VERIFIED'},
 '11371':{url:'https://www.tpex.org.tw/web/stock/aftertrading/otc_quotes_no1430/stk_wn1430_result.php?l=zh-tw&o=data&se=EW',headers:CSV,provenance:'existing diagnostic candidate; current government download mapping NOT_VERIFIED'},
 'openapi-quotes':{url:'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes',headers:JSON_HEADERS},
 'openapi-close':{url:'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes',headers:JSON_HEADERS},
});
export function requestPlan(target,variant){
 const t=TARGETS[target];if(!t||!['A','B','C'].includes(variant))throw Error('FIXED_TARGET_REQUIRED');
 const headers=variant==='B'?{'User-Agent':BROWSER_UA,Accept:'application/json, text/plain, */*','Accept-Language':'zh-TW,zh;q=0.9,en;q=0.8'}:{...t.headers,...(variant==='C'?{'User-Agent':BROWSER_UA}:{})};
 return {url:t.url,variant,headers,method:'GET',redirect:'manual',timeoutMs:5000,byteLimit:1500000,maxAttempts:1,followRedirects:false,providerEnabled:false};
}
/** Safe response classification, not a market validator. A JSON200 is never a data PASS. */
export function classifyResponse(status,contentType,body){
 if(status===403)return {status:'FAILED_403',reason:'HTTP_403',validJson:false};
 if(status===302)return {status:'FAILED_302',reason:'HTTP_302',validJson:false};
 if(status!==200)return {status:'PARTIAL_DATA',reason:'HTTP_'+status,validJson:false};
 if(!/application\/json|text\/json/i.test(contentType||'')||/^\s*</.test(body))return {status:'PARTIAL_DATA',reason:'NON_JSON_RESPONSE',validJson:false};
 try{JSON.parse(body);}catch{return {status:'PARTIAL_DATA',reason:'INVALID_JSON',validJson:false};}
 return {status:'PARTIAL_DATA',reason:'OFFICIAL_MARKET_VALIDATION_REQUIRED',validJson:true};
}
