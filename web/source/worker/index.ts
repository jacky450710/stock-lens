import {smartScreenRead} from '../lib/smart-screen-source';
import {analyticsReaderOptions} from '../lib/dashboard-reader-options';
import {readTodayMarketSummary} from '../lib/today-market-summary';
import {validDate,latestCompletedDate} from '../lib/data-integrity';
import {dashboardBatch,dashboardGeneration} from '../lib/nas-dashboard-source';
import {withNasReadContext} from '../lib/nas-read-context';
import {nativeSourceUpdate,SOURCE_UPDATE_PATH,nativeBrowserUpdate,SOURCE_BROWSER_UPDATE_PATH} from '../lib/source-update-host';
import hosting from '../.openai/hosting.json';
import {marketReaderEnvironment} from '../lib/site-mode';
import {marketReaderResponse} from '../lib/market-reader-source';
import {MARKET_READER_PATH} from '../lib/market-reader-protocol';
import {jsonUtf8} from '../lib/json-response';
import {productMarketResource,productMarketResponse} from '../lib/source-product-reader';
import handler from 'vinext/server/app-router-entry';
import {HTTP_DIAGNOSTIC_PATH,sourceHttpDiagnostics,sourceIdentityBootstrap} from '../lib/source-http-diagnostics';

// Product UI plus published-only reads. Never dispatch legacy API routes/jobs.
// The published-snapshot Reader has its own default-off switch and exact-client
// HMAC authorization; the Sites private service gate remains required outside it.
const SOURCE='appgprj_6ac7d3e5dd448191a733e606cae4b7b2';
const denied=()=>jsonUtf8({error:'資料寫入與管理功能維持停用',errorCode:'SOURCE_READONLY_DIAGNOSTIC_MODE',writesEnabled:false,autoRetry:false},{status:503,headers:{'Cache-Control':'private, no-store'}});
const worker={
  // Scheduled delivery is deliberately inert, even if sent by an old schedule.
  async scheduled(){return;},
  async fetch(request:Request,bindings:any,ctx:any){
    const url=new URL(request.url),vars=marketReaderEnvironment() as any;
    // Authenticate before any read. Default is published-only; separately gated
    // read-through capabilities never dispatch quota mutations or Writers.
    // Diagnostic configuration must use this invocation's runtime bindings.
    // Existing product Reader/configuration behavior remains unchanged.
    const diagnosticVars=Object.fromEntries(['STOCK_LENS_MODE','DATA_JOB_OWNER_PRIVATE','SOURCE_HTTP_DIAGNOSTICS_UNTIL','SOURCE_HTTP_DIAGNOSTICS_ENABLED','SOURCE_UPDATER_OWNER_USER_ID','SOURCE_HTTP_MIS_PROBE_APPROVED','SOURCE_HTTP_BOOTSTRAP_UNTIL','SOURCE_HTTP_BOOTSTRAP_OWNER_EMAIL_SHA256'].map(key=>[key,typeof bindings[key]==='string'?bindings[key]:vars[key]]));
    if(url.pathname===HTTP_DIAGNOSTIC_PATH+'/bootstrap')return sourceIdentityBootstrap(request,diagnosticVars,hosting.project_id);
    if([HTTP_DIAGNOSTIC_PATH,HTTP_DIAGNOSTIC_PATH+'/readiness'].includes(url.pathname))return sourceHttpDiagnostics(request,diagnosticVars,hosting.project_id);
    if(hosting.project_id!==SOURCE||vars.DATA_JOB_OWNER_PRIVATE!=='1'||vars.STOCK_LENS_MODE!=='unlocked')return denied();
    if(url.pathname===SOURCE_BROWSER_UPDATE_PATH)return nativeBrowserUpdate(request);
    if(url.pathname===SOURCE_UPDATE_PATH||url.pathname==='/api/data-refresh')return nativeSourceUpdate(request);
    if(url.pathname===MARKET_READER_PATH)return withNasReadContext(request,()=>marketReaderResponse(request));
    if(url.pathname==='/api/mode'&&['GET','HEAD'].includes(request.method))return jsonUtf8({mode:'unlocked'},{headers:{'Cache-Control':'private, no-store'}});
    if(url.pathname==='/api/today-market-summary'){
      const date=url.searchParams.get('date')||latestCompletedDate();
      if(request.method!=='GET')return jsonUtf8({errorCode:'MARKET_METHOD_REJECTED'},{status:405});
      if(!validDate(date)||date>latestCompletedDate())return jsonUtf8({errorCode:'MARKET_DATE_INVALID'},{status:400,headers:{'Cache-Control':'private, no-store'}});
      const summary=await readTodayMarketSummary(date);console.info(JSON.stringify({event:'today_market_summary',requestedDate:date,indexDate:summary.index?.date,indexSource:summary.index?.source,indexChangePercent:summary.index?.changePercent,foreignDate:summary.foreign?.date,foreignSource:summary.foreign?.source,errors:summary.errors}));
      return jsonUtf8(summary,{headers:{'Cache-Control':'private, no-store','CDN-Cache-Control':'no-store'}});
    }
    if(url.pathname==='/api/today-dashboard'||url.pathname==='/api/institutional-anomaly'&&!url.searchParams.has('symbol')){
      if(request.method!=='GET')return jsonUtf8({errorCode:'DASHBOARD_METHOD_REJECTED'},{status:405});
      try{if(url.searchParams.has('screen')){const opts=analyticsReaderOptions('dashboard',url.searchParams);return jsonUtf8(await smartScreenRead(opts.screen,opts.dates,opts.months,opts.window==='5'?5:21,opts.refresh==='1'),{headers:{'Cache-Control':'private, no-store'}});}if(url.searchParams.get('meta')==='1')return jsonUtf8(await dashboardGeneration(),{headers:{'Cache-Control':'private, no-store'}});const batch=await dashboardBatch(Number(url.searchParams.get('cursor')||0),url.searchParams.get('generation')||'',url.searchParams.get('refresh')==='1');return jsonUtf8(url.pathname==='/api/institutional-anomaly'?{...batch,tradeDate:batch.analytics?.tradeDate,records:batch.analytics?.records||[],source:'NAS R2 server analytics'}:batch,{headers:{'Cache-Control':'private, no-store'}});}catch(e){const code=e instanceof Error&&/^[A-Z][A-Z0-9_]+$/.test(e.message)?e.message:'DASHBOARD_UNAVAILABLE';return jsonUtf8({errorCode:code},{status:code==='DASHBOARD_GENERATION_CHANGED'?409:503,headers:{'Cache-Control':'private, no-store'}});}
    }
    if(productMarketResource(url))return withNasReadContext(request,()=>productMarketResponse(request));
    // Only the existing homepage is dispatched into the application router.
    // No server action, member/admin page, internal route or legacy API can pass.
    if(['GET','HEAD'].includes(request.method)){
      if(url.pathname==='/'){
        const response=await handler.fetch(request,{ASSETS:bindings.ASSETS},ctx);
        const headers=new Headers(response.headers);headers.set('Cache-Control','private, no-store');
        return new Response(request.method==='HEAD'?null:response.body,{status:response.status,headers});
      }
      if(/^\/assets\/[A-Za-z0-9_-]+\.(?:js|css|woff2?)$/.test(url.pathname)||['/favicon.svg','/manifest.webmanifest','/sw.js','/icons/icon-192.png','/icons/icon-512.png','/icons/apple-touch-icon.png'].includes(url.pathname))return bindings.ASSETS.fetch(request);
    }
    // Historical diagnostics, membership/admin and every updater stay closed,
    // including callers possessing the broad platform transport credential.
    return denied();
  },
};
// No queue, Workflow, Durable Object, retry or application event exports.
export default worker;
