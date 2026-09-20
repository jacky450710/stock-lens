import {refreshAnomalyUniverse} from '../lib/institutional-history-sync';
import {GET as anomalyGET} from '../app/api/institutional-anomaly/route';
import {GET as summaryGET} from '../app/api/stock-summary/route';
/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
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
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if(request.method==='GET'&&(url.pathname==='/api/institutional-anomaly'||url.pathname==='/api/stock-summary')){
      const started=performance.now(),edge=(caches as any).default;
      const force=url.searchParams.get('refresh')==='1';
      const key=new Request(url.toString(),{method:'GET'});
      if(!force&&edge){const hit=await edge.match(key);if(hit){const headers=new Headers(hit.headers);headers.set('Server-Timing',`edge;dur=${(performance.now()-started).toFixed(1)}`);headers.set('X-Snapshot-Cache','HIT');return new Response(hit.body,{status:hit.status,headers})}}
      const response=await (url.pathname==='/api/stock-summary'?summaryGET:anomalyGET)(request);
      if(response.ok&&edge){
        const target=new URL(url);target.searchParams.delete('refresh');
        const cached=new Response(response.clone().body,{status:response.status,headers:response.headers});cached.headers.set('Cache-Control','public, max-age=30');
        ctx.waitUntil(edge.put(new Request(target.toString()),cached));
      }
      const headers=new Headers(response.headers);headers.set('X-Snapshot-Cache','MISS');headers.append('Server-Timing',`read;dur=${(performance.now()-started).toFixed(1)}`);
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
    return response;
  },
};

export default worker;
