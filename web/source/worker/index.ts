import {readOnlyApiMethod} from '../lib/read-only-api-method';
import {modeResponse} from '../lib/mode-response';
import {readSnapshot} from './public-snapshot';
import {isPublicAsset,secureResponse} from './response-policy';
import {isNewsScreen,publishedNewsResponse,publishedTdccResponse,publishedTdccSummaryResponse} from '../lib/nas-institutional-reader';
import {getGooayeMentions} from '../lib/gooaye-reader';
import {smartScreenRead} from '../lib/smart-screen-source';
import {analyticsReaderOptions} from '../lib/dashboard-reader-options';
import {readCachedTodayMarketSummary} from '../lib/screen-market-source';
import {validDate,latestCompletedDate} from '../lib/data-integrity';
import {dashboardBatch,dashboardGeneration,dashboardRoots} from '../lib/nas-dashboard-source';
import {withNasReadContext} from '../lib/nas-read-context';
import hosting from '../.openai/hosting.json';
import {sourceRuntimeReadiness} from '../lib/site-mode';
import {withSourceRuntime} from '../lib/source-runtime-context';
import {SOURCE_PAGES_REVISION,SOURCE_PAGES_CONTRACT} from '../lib/source-pages-build';
import {marketReaderResponse} from '../lib/market-reader-source';
import {MARKET_READER_PATH} from '../lib/market-reader-protocol';
import {jsonUtf8} from '../lib/json-response';
import {productMarketResource,productMarketResponse} from '../lib/source-product-reader';
import handler from 'vinext/server/app-router-entry';


// Product UI plus published-only reads. Never dispatch legacy API routes/jobs.
// The published-snapshot Reader has its own default-off switch and exact-client
// HMAC authorization; the Sites private service gate remains required outside it.
const denied=()=>jsonUtf8({error:'資料寫入與管理功能維持停用',errorCode:'SOURCE_READONLY_DIAGNOSTIC_MODE',writesEnabled:false,autoRetry:false},{status:503,headers:{'Cache-Control':'private, no-store'}});
const worker={
  // Scheduled delivery is deliberately inert, even if sent by an old schedule.
  async scheduled(){return;},
  async fetch(request:Request,bindings:any,ctx:any){
   const url=new URL(request.url);
   if(url.pathname.startsWith('/api/')&&request.method!=='GET'&&request.method!=='HEAD'){
    const response=readOnlyApiMethod(request);
    if(response)return secureResponse(request,response);
   }
   return withSourceRuntime(bindings,async()=>{
    // Every read still requires the exact Source identity and explicit readonly mode.
    // Mutation routes are never mounted in this Pages Worker, regardless of env flags.
    if(!['GET','HEAD'].includes(request.method))return secureResponse(request,jsonUtf8({errorCode:'SOURCE_METHOD_NOT_ALLOWED',writesEnabled:false},{status:405,headers:{Allow:'GET, HEAD','Cache-Control':'no-store'}}));
    const readiness=sourceRuntimeReadiness(hosting.project_id,typeof bindings.ASSETS?.fetch==='function');
    if(url.pathname==='/api/runtime-status'){const payload={contract:SOURCE_PAGES_CONTRACT,revision:SOURCE_PAGES_REVISION,...readiness};return secureResponse(request,new Response(request.method==='HEAD'?null:JSON.stringify(payload),{status:readiness.ready?200:503,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Stock-Lens-Revision':SOURCE_PAGES_REVISION}}));}
    if(!readiness.ready)return secureResponse(request,denied());
    try {
      return await readSnapshot(request,url,ctx,()=>dispatch(request,url,bindings,ctx));
    } catch {
      // Keep unexpected upstream failures inside the response policy.
      const failure = jsonUtf8({errorCode:'SOURCE_READ_UNAVAILABLE'},{status:503});
      return secureResponse(request,request.method==='HEAD'?new Response(null,failure):failure);
    }
   });
  },
};
async function dispatch(request:Request,url:URL,bindings:any,ctx:any):Promise<Response>{
    if(url.pathname===MARKET_READER_PATH)return withNasReadContext(request,()=>marketReaderResponse(request));
    if(url.pathname==='/api/mode'&&['GET','HEAD'].includes(request.method))return modeResponse('unlocked');
    if(url.pathname==='/api/tdcc-summary')return publishedTdccSummaryResponse(request);
    if(url.pathname==='/api/tdcc')return publishedTdccResponse(request);
    if(url.pathname==='/api/youtube-analysis'){
      if(request.method!=='GET')return jsonUtf8({errorCode:'SOURCE_METHOD_NOT_ALLOWED'},{status:405,headers:{Allow:'GET','Cache-Control':'private, no-store'}});
      if(url.search)return jsonUtf8({errorCode:'MARKET_READER_REQUEST_INVALID'},{status:400,headers:{'Cache-Control':'private, no-store'}});
      return publishedNewsResponse('youtube-analysis',false);
    }
    if(url.pathname==='/api/today-market-summary'){
      const date=url.searchParams.get('date')||latestCompletedDate();
      if(request.method!=='GET')return jsonUtf8({errorCode:'MARKET_METHOD_REJECTED'},{status:405});
      if(!validDate(date)||date>latestCompletedDate())return jsonUtf8({errorCode:'MARKET_DATE_INVALID'},{status:400,headers:{'Cache-Control':'private, no-store'}});
      const summary=await readCachedTodayMarketSummary(date,url.searchParams.get('refresh')==='1');console.info(JSON.stringify({event:'today_market_summary',requestedDate:date,indexDate:summary.index?.date,indexSource:summary.index?.source,indexChangePercent:summary.index?.changePercent,foreignDate:summary.foreign?.date,foreignSource:summary.foreign?.source,errors:summary.errors}));
      return jsonUtf8(summary,{headers:{'Cache-Control':'private, no-store','CDN-Cache-Control':'no-store'}});
    }
    if(url.pathname==='/api/today-dashboard'||url.pathname==='/api/institutional-anomaly'&&!url.searchParams.has('symbol')){
      if(request.method!=='GET')return jsonUtf8({errorCode:'DASHBOARD_METHOD_REJECTED'},{status:405});
      if(url.pathname==='/api/today-dashboard'&&url.searchParams.get('screen')==='gooaye'){
        let opts:Record<string,string>;
        try{opts=analyticsReaderOptions('dashboard',url.searchParams);}catch{return jsonUtf8({errorCode:'MARKET_READER_REQUEST_INVALID'},{status:400});}
        return jsonUtf8(await getGooayeMentions(opts.gooayeSymbol),{headers:{'Cache-Control':'private, no-store'}});
      }
      try{if(url.searchParams.has('screen')){const opts=analyticsReaderOptions('dashboard',url.searchParams);if(isNewsScreen(opts.screen))return publishedNewsResponse(opts.screen,false);return jsonUtf8(await smartScreenRead(opts.screen,opts.dates??opts.date,opts.months,opts.window==='5'?5:opts.window==='60'?60:21,opts.refresh==='1',opts.cursor,opts.generation,opts.financialMarket,opts.symbols),{headers:{'Cache-Control':'private, no-store'}});}if(url.searchParams.get('roots')==='1')return jsonUtf8(await dashboardRoots(url.searchParams.get('refresh')==='1'),{headers:{'Cache-Control':'private, no-store'}});if(url.searchParams.get('meta')==='1')return jsonUtf8(await dashboardGeneration(),{headers:{'Cache-Control':'private, no-store'}});const batch=await dashboardBatch(Number(url.searchParams.get('cursor')||0),url.searchParams.get('generation')||'',url.searchParams.get('refresh')==='1',url.searchParams.get('lean')==='1');return jsonUtf8(url.pathname==='/api/institutional-anomaly'?{...batch,tradeDate:batch.analytics?.tradeDate,records:batch.analytics?.records||[],source:'NAS R2 server analytics'}:batch,{headers:{'Cache-Control':'private, no-store'}});}catch(e){const code=e instanceof Error&&/^[A-Z][A-Z0-9_]+$/.test(e.message)?e.message:'DASHBOARD_UNAVAILABLE';return jsonUtf8({errorCode:code},{status:code==='DASHBOARD_GENERATION_CHANGED'?409:code==='MARKET_READER_REQUEST_INVALID'&&['ma-cross','ma-cross-market','hot-history','hot-history-market','hot-trends'].includes(url.searchParams.get('screen')||'')?400:503,headers:{'Cache-Control':'private, no-store'}});}
    }
    if(productMarketResource(url))return withNasReadContext(request,()=>productMarketResponse(request));
    // Only public product pages are dispatched into the application router.
    // No server action, member/admin page, internal route or legacy API can pass.
    if(['GET','HEAD'].includes(request.method)){
      if(url.pathname==='/'||url.pathname==='/youtube-analysis'||url.pathname==='/youtube-analysis/'){
        const response=await handler.fetch(request,{ASSETS:bindings.ASSETS},ctx);
        const headers=new Headers(response.headers);headers.set('Cache-Control','private, no-store');
        return new Response(request.method==='HEAD'?null:response.body,{status:response.status,headers});
      }
      if(isPublicAsset(url.pathname))return bindings.ASSETS.fetch(request);
    }
    // Historical diagnostics, membership/admin and every updater stay closed,
    // including callers possessing the broad platform transport credential.
    return denied();
}
// No queue, Workflow, Durable Object, retry or application event exports.
export default worker;
