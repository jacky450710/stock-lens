import {prepareTechnicalHistory} from '../app/api/stock/route';
import {runHistoricalBackfill} from '../lib/market-history-backfill';
import {runPostCloseRefresh} from '../lib/post-close-refresh';
import {bindMarketSourceEnvironment} from '../lib/market-source-proxy';
import {refreshAnomalyUniverse} from '../lib/institutional-history-sync';
import {GET as anomalyGET} from '../app/api/institutional-anomaly/route';
import {GET as summaryGET} from '../app/api/stock-summary/route';
/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  MARKET_SOURCE_PROXY_URL?:string;
  MARKET_SOURCE_PROXY_ANON_KEY?:string;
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
  scheduled(controller:{scheduledTime:number}, env:Env, ctx:ExecutionContext) {
    bindMarketSourceEnvironment(env as unknown as Record<string,any>);
    ctx.waitUntil((async()=>{await runPostCloseRefresh(controller.scheduledTime);await runHistoricalBackfill()})());
  },
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    bindMarketSourceEnvironment(env as unknown as Record<string,any>);
    const url = new URL(request.url);
    // Return the D1 response first. One persisted, resumable background job is
    // kicked by lightweight polling even before close or without native cron.
    if(request.method==='GET'&&url.searchParams.get('refresh')!=='1'&&url.searchParams.get('quotes')!=='1'&&!url.searchParams.has('period')&&['/api/market-flow','/api/market-status','/api/market-history-status'].includes(url.pathname))ctx.waitUntil(runHistoricalBackfill());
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
    const id=url.searchParams.get('id')||'';
    if(response.ok&&url.pathname==='/api/stock'&&/^\d{4,6}$/.test(id)&&(request.method==='POST'||url.searchParams.get('history')==='1')){
      ctx.waitUntil(prepareTechnicalHistory(id,url.searchParams.get('history')==='1'&&url.searchParams.get('refresh')==='1').catch(()=>{}));
    }
    return response;
  },
};

export default worker;
