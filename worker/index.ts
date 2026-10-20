import hosting from '../.openai/hosting.json';
import {marketReaderEnvironment} from '../lib/site-mode';
import {readonlyMarketInspection} from '../lib/market-readonly-inspection';
import {marketReaderResponse} from '../lib/market-reader-source';
import {MARKET_READER_PATH} from '../lib/market-reader-protocol';

// Dedicated read-only entrypoint. Never dispatch the product router or jobs.
// The published-snapshot Reader has its own default-off switch and exact-client
// HMAC authorization; the Sites private service gate remains required outside it.
export const SOURCE_READONLY_DIAGNOSTIC_BUILD = true;
const SOURCE='appgprj_6ac7d3e5dd448191a733e606cae4b7b2';
const denied=()=>Response.json({error:'SOURCE_READONLY_DIAGNOSTIC_MODE',writesEnabled:false},{status:503,headers:{'Cache-Control':'private, no-store'}});
const datasets=new Map([
  ['inventory',null],['price:TPEx','2026-10-12'],
  ['institutional:TPEx','2026-10-14'],['derived:market',null],
]);
const worker={
  // Scheduled delivery is deliberately inert, even if sent by an old schedule.
  async scheduled(){return;},
  async fetch(request:Request){
    const url=new URL(request.url),vars=marketReaderEnvironment() as any;
    if(hosting.project_id!==SOURCE||vars.DATA_JOB_OWNER_PRIVATE!=='1'||vars.STOCK_LENS_MODE!=='unlocked')return denied();
    // Authenticate before any snapshot read. No provider fetch, refresh, quota
    // mutation or writer dispatch is allowed through this endpoint.
    if(url.pathname===MARKET_READER_PATH)return marketReaderResponse(request);
    // Native Sites owner access policy remains the outer authentication boundary.
    // No browser-supplied user ID, legacy member provisioning or bypass token.
    if(request.method!=='GET'||url.pathname!=='/internal/data-update'||url.searchParams.get('operation')!=='inspect-readonly')return denied();
    if(request.headers.has('origin')&&request.headers.get('origin')!==url.origin)return Response.json({error:'Forbidden'},{status:403,headers:{'Cache-Control':'private, no-store'}});
    const keys=[...url.searchParams.keys()];
    if(keys.some(k=>!['operation','dataset','date'].includes(k))||new Set(keys).size!==keys.length)return denied();
    const dataset=url.searchParams.get('dataset');
    if(!dataset||!datasets.has(dataset)||url.searchParams.get('date')!==datasets.get(dataset))return denied();
    return readonlyMarketInspection(request);
  },
};
// No queue, Workflow, Durable Object, retry or application event exports.
export default worker;
