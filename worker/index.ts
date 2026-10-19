import {assertSiteConfiguration} from '../lib/site-mode';
import {checkLockedRequest,accessFailure} from '../lib/locked-request-access';
import {dataUpdateResponse} from '../lib/data-update-access';
import {runUpdateStep} from '../lib/premium-data-update';
import {PREMIUM_EXPORT_PATH,premiumExportResponse} from '../lib/premium-data-replication';
import {TRUSTED_SYNC_PATH,trustedSnapshotResponse} from '../lib/trusted-market-snapshot';
import {backfillMarketSnapshots} from '../lib/market-snapshot-backfill';
import {runConsistencyAudit} from '../lib/stock-consistency-audit';
import {etfJobResponse,runEtfBackfill,ensureHotEtfBackfill} from '../lib/etf-backfill';
import {refreshRevenueHistory} from '../lib/revenue-history';
import {readSnapshot} from '../lib/server-snapshot';
import {refreshInstitutionalHistory} from '../lib/institutional-history-store';
import {refreshStockNews} from '../lib/stock-news-cache';
import {locked} from '../lib/site-mode';
import {refreshRankingSnapshots} from '../lib/ranking-initialization';
import {GET as anomalyGET} from '../app/api/institutional-anomaly/route';
import {GET as summaryGET} from '../app/api/stock-summary/route';
/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  MARKET_SYNC_UPSTREAM?: string;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const worker = {
  async scheduled(_event:unknown,_env:Env,ctx:ExecutionContext){assertSiteConfiguration();ctx.waitUntil(runUpdateStep().catch(e=>console.error('premium_schedule_failed',e instanceof Error?e.message:'UPDATE_FAILED')))},
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try{assertSiteConfiguration();}catch(error){return accessFailure(error);}
    const url = new URL(request.url);
    const boundaryPath=url.pathname.replace(/\/+$/,'')||'/';
    if(boundaryPath.startsWith('/api/')||boundaryPath==='/admin'){
      const denied=await checkLockedRequest(request,boundaryPath==='/admin'?'admin':undefined);
      if(denied)return denied;
    }
    if(['/internal/data-update','/internal/etf-backfill','/mcp'].includes(boundaryPath)){
      const denied=await checkLockedRequest(request,'admin');if(denied)return denied;
    }
    if(url.pathname===TRUSTED_SYNC_PATH)return trustedSnapshotResponse(request);
    if(url.pathname===PREMIUM_EXPORT_PATH)return premiumExportResponse(request);
    if(url.pathname==='/internal/data-update')return dataUpdateResponse(request);
    if(['/mcp','/internal/etf-backfill'].includes(url.pathname))return etfJobResponse(request);
    if(request.method==='POST'&&['/api/data-refresh','/api/admin/data-update'].includes(url.pathname)){
      if(url.pathname.includes('/admin/')){try{const {requireAdmin,sameOrigin}=await import('../lib/membership');sameOrigin(request);await requireAdmin(request)}catch(e){const {failure}=await import('../lib/membership');return failure(e)}}
      else if(request.headers.get('origin')!==url.origin)return Response.json({error:'Forbidden'},{status:403});
      ctx.waitUntil(runUpdateStep().catch(()=>{}));return Response.json({status:'queued',message:'背景更新工作已啟動；同資料集已有工作時會共用進度。'},{status:202,headers:{'Cache-Control':'no-store'}});
    }
    if(request.method==='GET'&&(url.pathname==='/api/institutional-anomaly'||url.pathname==='/api/stock-summary')){
      const started=performance.now();
      const response=await (url.pathname==='/api/stock-summary'?summaryGET:anomalyGET)(request);
      const headers=new Headers(response.headers);headers.set('Cache-Control','private, no-store');headers.append('Server-Timing',`read;dur=${(performance.now()-started).toFixed(1)}`);
      return new Response(response.body,{status:response.status,headers});
    }

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }

    const response = await handler.fetch(request, env, ctx);
    if(response.ok&&['/api/market-flow','/api/market-heatmap'].includes(url.pathname)&&url.searchParams.get('refresh')==='1')ctx.waitUntil(runUpdateStep().catch(()=>{}));
    if(response.ok&&request.method==='GET'&&url.pathname==='/api/stock-news'&&/^\d{4,6}$/.test(url.searchParams.get('id')||''))ctx.waitUntil(refreshStockNews(url.searchParams.get('id')!).catch(()=>{}));
    if(response.ok&&url.pathname==='/api/stock'&&(/^\d{4,6}$/.test(url.searchParams.get('id')||''))&&(request.method==='POST'||url.searchParams.get('secondary')==='1'))ctx.waitUntil((async()=>{const base=(await readSnapshot<any>(`stock:${url.searchParams.get('id')}`))?.data;if(base?.bars?.length)await Promise.allSettled([refreshInstitutionalHistory(base),refreshRevenueHistory(base)])})().catch(()=>{}));
    return response;
  },
};

export default worker;
