import hosting from '../.openai/hosting.json';
import {marketReaderEnvironment} from '../lib/site-mode';
import {marketReaderResponse} from '../lib/market-reader-source';
import {MARKET_READER_PATH} from '../lib/market-reader-protocol';
import {jsonUtf8} from '../lib/json-response';

// Dedicated read-only entrypoint. Never dispatch the product router or jobs.
// The published-snapshot Reader has its own default-off switch and exact-client
// HMAC authorization; the Sites private service gate remains required outside it.
export const SOURCE_READONLY_DIAGNOSTIC_BUILD = true;
const SOURCE='appgprj_6ac7d3e5dd448191a733e606cae4b7b2';
const denied=()=>jsonUtf8({error:'資料寫入與管理功能維持停用',errorCode:'SOURCE_READONLY_DIAGNOSTIC_MODE',writesEnabled:false,autoRetry:false},{status:503,headers:{'Cache-Control':'private, no-store'}});
const worker={
  // Scheduled delivery is deliberately inert, even if sent by an old schedule.
  async scheduled(){return;},
  async fetch(request:Request){
    const url=new URL(request.url),vars=marketReaderEnvironment() as any;
    if(hosting.project_id!==SOURCE||vars.DATA_JOB_OWNER_PRIVATE!=='1'||vars.STOCK_LENS_MODE!=='unlocked')return denied();
    // Authenticate before any snapshot read. No provider fetch, refresh, quota
    // mutation or writer dispatch is allowed through this endpoint.
    if(url.pathname===MARKET_READER_PATH)return marketReaderResponse(request);
    // Historical diagnostics, product/member/admin routes and every updater
    // remain unreachable even if a caller possesses the platform gate token.
    return denied();
  },
};
// No queue, Workflow, Durable Object, retry or application event exports.
export default worker;
