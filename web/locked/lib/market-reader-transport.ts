import {MarketReaderError,MARKET_READER_PATH} from './market-reader-protocol';
export const PAGES_READER_ORIGIN='https://stock-lens-unlocked-jacky.pages.dev';
export const SITES_READER_ORIGIN='https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site';
/** Only a compile-pinned Source is allowed. Pages uses request/response HMAC;
 * OAI-Sites-Authorization is exclusively the legacy platform's outer gate. */
export function readerTransportHeaders(pinnedOrigin:string,endpoint:string,sitesToken:unknown):Record<string,string>{
 if(![PAGES_READER_ORIGIN,SITES_READER_ORIGIN].includes(pinnedOrigin)||endpoint!==pinnedOrigin+MARKET_READER_PATH)throw new MarketReaderError('MARKET_READER_ENDPOINT_MISSING');
 if(pinnedOrigin===PAGES_READER_ORIGIN)return {Accept:'application/json'};
 if(typeof sitesToken!=='string'||!sitesToken)throw new MarketReaderError('MARKET_READER_TRANSPORT_NOT_AUTHORIZED');
 return {Accept:'application/json','OAI-Sites-Authorization':'Bearer '+sitesToken};
}
