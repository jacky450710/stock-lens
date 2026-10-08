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
  async scheduled(_event:unknown,_env:Env,ctx:ExecutionContext){ctx.waitUntil(Promise.allSettled([runEtfBackfill(),_env.MARKET_SYNC_UPSTREAM?backfillMarketSnapshots().then(()=>runConsistencyAudit(true)):Promise.allSettled([backfillMarketSnapshots(),runConsistencyAudit(true)])]))},
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if(url.pathname===TRUSTED_SYNC_PATH)return trustedSnapshotResponse(request);
    if(request.method==='GET'&&['/','/api/mode','/api/member'].includes(url.pathname)){
      const started=Date.now();
      // Replication and a whole-universe audit must not share one request's 30-second background budget.
      // A following cache hit runs the audit independently; scheduled events may run both sequentially.
      ctx.waitUntil(env.MARKET_SYNC_UPSTREAM?backfillMarketSnapshots().then(r=>r?.status==='running'||r?.updatedAt>=started?null:runConsistencyAudit()):Promise.allSettled([backfillMarketSnapshots(),runConsistencyAudit()]));
    }
    if(request.method==='GET'&&['/','/api/mode','/api/member'].includes(url.pathname))ctx.waitUntil(ensureHotEtfBackfill().catch(e=>console.error('hot_etf_backfill_failed',e instanceof Error?e.message:'unknown')));

    if(['/mcp','/internal/etf-backfill'].includes(url.pathname))return etfJobResponse(request);
    if(locked()&&url.pathname.startsWith('/api/')&&!['/api/member','/api/mode','/api/admin/members','/api/stock','/api/diagnostics','/api/stock-news'].includes(url.pathname)){try{const {authenticated}=await import('../lib/membership');const m=await authenticated(request);if(!m.canAnalyze)return Response.json({error:'沒有存取權限'},{status:403,headers:{'Cache-Control':'no-store'}})}catch(e){const {failure}=await import('../lib/membership');return failure(e)}}
    if(locked()&&url.pathname==='/admin'){try{const {requireAdmin}=await import('../lib/membership');await requireAdmin(request)}catch(e){const {failure}=await import('../lib/membership');return failure(e)}}
    let rootReady=!locked();if(locked()&&url.pathname==='/'){try{const {authenticated}=await import('../lib/membership');rootReady=(await authenticated(request)).canAnalyze}catch{rootReady=false}}
    if((url.pathname!=='/'||rootReady)&&request.method==='GET'&&['/','/api/institutional-anomaly','/api/market-flow','/api/etf-flow'].includes(url.pathname))ctx.waitUntil(refreshRankingSnapshots().catch(e=>console.error('ranking_refresh_failed',e instanceof Error?e.name:'unknown')));
    if(request.method==='GET'&&(url.pathname==='/api/institutional-anomaly'||url.pathname==='/api/stock-summary')){
      const started=performance.now();
      const response=await (url.pathname==='/api/stock-summary'?summaryGET:anomalyGET)(request);
      const headers=new Headers(response.headers);headers.append('Server-Timing',`read;dur=${(performance.now()-started).toFixed(1)}`);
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
    if(response.ok&&request.method==='GET'&&url.pathname==='/api/stock-news'&&/^\d{4,6}$/.test(url.searchParams.get('id')||''))ctx.waitUntil(refreshStockNews(url.searchParams.get('id')!).catch(()=>{}));
    if(response.ok&&url.pathname==='/api/stock'&&(/^\d{4,6}$/.test(url.searchParams.get('id')||''))&&(request.method==='POST'||url.searchParams.get('secondary')==='1'))ctx.waitUntil((async()=>{const base=(await readSnapshot<any>(`stock:${url.searchParams.get('id')}`))?.data;if(base?.bars?.length)await Promise.allSettled([refreshInstitutionalHistory(base),refreshRevenueHistory(base)])})().catch(()=>{}));
    return response;
  },
};

export default worker;
