export const STOCK_ANALYSIS_CONTRACT='stock-analysis-data-v1';
/** Dedicated read-only contract; no membership, provider, Writer or sync credentials. */
import {jsonUtf8} from './json-response';
export const MARKET_READER_SOURCE_ID='appgprj_6ac7d3e5dd448191a733e606cae4b7b2';
export const MARKET_READER_CLIENT_ID='appgprj_6ad569d4c89c8191a573bd4568f3bcda';
export const MARKET_READER_ORIGIN='https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site';
export const MARKET_READER_PATH='/api/locked-v2-market-reader';
export const MARKET_READER_VERSION='locked-v2-published-reader-v1';
export const MARKET_RESOURCES=['summary','search','heatmap','flow-summary','flow-history','star-map','status','stock','intraday','quote','secondary','history','news','peer-pe','anomalies','anomaly-stock','etf','institutional','revenue','diagnostics'] as const;
export type MarketResource=typeof MARKET_RESOURCES[number];
export function resourceValid(resource:unknown):resource is MarketResource{return MARKET_RESOURCES.includes(resource as MarketResource);}
export function symbolResource(resource:MarketResource){return ['summary','stock','intraday','quote','secondary','history','news','peer-pe','anomaly-stock','institutional','revenue','diagnostics'].includes(resource);}
export class MarketReaderError extends Error{constructor(public code:string,public status=503,public upstreamStatus:number|null=null){super(code);}}
export async function readerMac(secret:string,text:string){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(text))),n=>n.toString(16).padStart(2,'0')).join('');}
export function macEqual(a:string,b:string){let difference=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)difference|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return difference===0;}
export function readerRequestText(time:string,nonce:string,path:string){return [MARKET_READER_VERSION,MARKET_READER_CLIENT_ID,time,nonce,path].join('\n');}
export function readerError(error:unknown){const e=error instanceof MarketReaderError?error:new MarketReaderError('MARKET_READER_UNAVAILABLE');return jsonUtf8({error:e.code==='MARKET_READER_INTRADAY_NOT_PUBLISHED'?'60 分 K 尚無已發布可信資料，來源取數尚未啟用。':'可信行情暫不可用，分析未完成時不扣試用次數',errorCode:e.code,upstreamStatus:e.upstreamStatus,autoRetry:false},{status:e.status,headers:{'Cache-Control':'private, no-store'}});}
