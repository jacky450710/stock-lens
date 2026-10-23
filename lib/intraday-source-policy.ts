// Explicit server source selection; Fugle remains opt-in for future acceptance.
export const INTRADAY_SAFE_HOLD = false;
export const INTRADAY_CACHE_MS = 5 * 60_000;
export function intradaySource(value?:string):'yahoo'|'fugle'{return value==='fugle'?'fugle':'yahoo';}
// No implicit opt-in from the presence of a key. Contract must be verified separately.
export function fugle429FallbackEnabled(value?:string,contract?:string){return value==='1'&&contract==='lots-start-regular-v1';}
export function yahooRateLimited(state:any){return state?.httpStatus===429||state?.status==='source_rate_limited';}
export const INTRADAY_RETRY_CONFIG={rateLimitMs:15*60_000,transientMs:60_000,maximumMs:60*60_000,concurrency:2};
export function intradayRetry(status:number|null,retryAfter:string|null,now=Date.now()){
 const seconds=retryAfter&&/^\d+$/.test(retryAfter)?Number(retryAfter)*1000:null;
 const headerMs=seconds??(retryAfter?Date.parse(retryAfter)-now:NaN);
 const minimum=status===429?INTRADAY_RETRY_CONFIG.rateLimitMs:INTRADAY_RETRY_CONFIG.transientMs;
 const delay=Math.min(INTRADAY_RETRY_CONFIG.maximumMs,Math.max(minimum,Number.isFinite(headerMs)?headerMs:0));
 return {status:status===429?'source_rate_limited':status===null?'source_timeout':'source_unavailable',httpStatus:status,nextRetryAt:new Date(now+delay).toISOString(),lastAttemptAt:new Date(now).toISOString(),source:'Yahoo Finance 5m OHLCV'};
}

/** Safe categories only: never echo provider bodies, URLs or authentication data. */
export function intradayFailure(error:unknown,now=Date.now()){
 const e=error instanceof Error?error:new Error('INTRADAY_BACKEND_ERROR'),message=e.message;
 const http=/^INTRADAY_SOURCE_HTTP_(\d{3})$/.exec(message),observed=(e as Error&{providerHttpStatus?:number}).providerHttpStatus,httpStatus=http?Number(http[1]):typeof observed==='number'&&observed>=100&&observed<=599?observed:null;
 let status=message.startsWith('INTRADAY_')?'validation_failed':'backend_error',errorCode=message.startsWith('INTRADAY_')?'INTRADAY_RESPONSE_INVALID':'INTRADAY_BACKEND_ERROR';
 if(http){status=httpStatus===429?'source_rate_limited':httpStatus===403?'source_forbidden':httpStatus===401?'source_auth_required':'source_http_error';errorCode='YAHOO_HTTP_'+httpStatus;}
 else if(/^(AbortError|TimeoutError)$/.test(e.name)){status='source_timeout';errorCode='YAHOO_TIMEOUT';}
 else if(message==='INTRADAY_NETWORK_ERROR'){status='source_network_error';errorCode='YAHOO_NETWORK_ERROR';}
 else if(message==='INTRADAY_JSON_INVALID'){status='source_invalid_json';errorCode='YAHOO_RESPONSE_INVALID_JSON';}
 else if(message==='INTRADAY_SOURCE_EMPTY'){status='source_empty';errorCode='YAHOO_EMPTY';}
 else if(message==='INTRADAY_RANGE_UNAVAILABLE'){status='source_range_unavailable';errorCode='YAHOO_RANGE_UNAVAILABLE';}
 else if(message==='INTRADAY_PROVIDER_SYMBOL_INVALID'){status='validation_failed';errorCode='YAHOO_SYMBOL_INVALID';}
 else if(message==='INTRADAY_PROVIDER_ERROR'){status='source_unavailable';errorCode='YAHOO_PROVIDER_ERROR';}
 return {...intradayRetry(httpStatus,null,now),status,errorCode,httpStatus};
}
export function intradayErrorMessage(value:{status?:number;sourceStatus?:string|null;message?:string;name?:string;errorCode?:string;upstreamStatus?:number|null}){
 const fugleCodes:Record<string,string>={FUGLE_LIVE_READ_DISABLED:'60 分 K 線上讀取未獲設定授權，尚未向供應商發出請求。',FUGLE_NOT_CONFIGURED:'Fugle 備援未配置可用憑證。',FUGLE_RATE_LIMITED:'Fugle 備援暫時限流，已停止重試。',FUGLE_LOCAL_RATE_LIMIT:'已達本次分鐘來源請求上限，請待冷卻後再試。',FUGLE_REQUEST_TIMEOUT:'Fugle 備援連線逾時，已停止本次請求。',FUGLE_NETWORK_ERROR:'Fugle 備援連線失敗，尚未取得有效回應。',FUGLE_INSUFFICIENT_DATA:'Fugle 備援不足 60 根完整 K 棒，暫不產生 MA60。'};
 if(value.errorCode==='FUGLE_AUTH_ERROR')return value.upstreamStatus===403?'Fugle 備援拒絕存取或方案未授權（HTTP 403）。':'Fugle 備援要求有效授權（HTTP 401）。';
 if(value.errorCode&&fugleCodes[value.errorCode])return fugleCodes[value.errorCode];
 if(value.errorCode==='MARKET_READER_INTRADAY_NOT_PUBLISHED'||value.message==='60 分 K 尚無已發布可信資料，來源取數尚未啟用。')return '60 分 K 尚無已發布可信資料，來源取數尚未啟用。';
 if((value.status===401||value.status===403)&&!value.sourceStatus)return value.message||'請先登入並確認存取權限。';
 if(value.name==='SyntaxError'&&!value.sourceStatus)return '60 分資料服務回應無法解析，請稍後再試。';
 if(value.message==='資料驗證未通過，保留最近有效資料')return '60 分資料格式驗證未通過，保留最近可信資料。';
 const messages:Record<string,string>={
  source_rate_limited:'Yahoo 分鐘來源暫時限流，請待冷卻後再試。',
  source_forbidden:'Yahoo 分鐘來源拒絕存取（HTTP 403）。',
  source_auth_required:'Yahoo 分鐘來源要求授權（HTTP 401）。',
  source_timeout:'分鐘來源連線逾時，請稍後再試。',
  source_network_error:'分鐘來源連線失敗，尚未取得有效回應。',
  source_invalid_json:'分鐘來源回應不是有效 JSON，暫不顯示 K 棒。',
  source_empty:'分鐘來源未回傳可用盤中資料。',
  source_range_unavailable:'分鐘來源不提供目前請求的日期範圍。',
  validation_failed:'分時資料格式、時間或股票代號驗證未通過。',
  backend_error:'60 分資料服務暫時無法讀取可信資料，請稍後再試。',
  source_http_error:'分鐘來源回傳錯誤狀態，暫不顯示 K 棒。',
  fugle_auth_required:'Fugle 備援要求有效授權（HTTP 401）。',
  fugle_forbidden:'Fugle 備援拒絕存取或方案未授權（HTTP 403）。',
  fugle_rate_limited:'Fugle 備援暫時限流，已停止重試。',
  fugle_timeout:'Fugle 備援連線逾時，已停止本次請求。',
  fugle_network_error:'Fugle 備援連線失敗，尚未取得有效回應。',
  fugle_validation_failed:'Fugle 備援資料未通過驗證，保留最近可信資料。',
  fugle_insufficient_history:'Fugle 備援不足 60 根完整 K 棒，暫不產生 MA60。',
  fugle_configuration_missing:'Fugle 備援未配置可用憑證。',
  fugle_unavailable:'Fugle 備援目前不可用，已停止本次請求。',
 };
 return messages[value.sourceStatus||'']||'60 分 K 暫無可用資料';
}
