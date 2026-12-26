import {readOnlyApiMethod} from '../lib/read-only-api-method';
import {isPublicAsset,secureResponse} from './response-policy';
import {assertSiteConfiguration} from '../lib/site-mode';
import {checkLockedRequest,accessFailure,LOCKED_API_POLICY,withLockedRequest} from '../lib/locked-request-access';
import {jsonUtf8} from '../lib/json-response';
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
  async scheduled(){return;},
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try{assertSiteConfiguration();}catch(error){return accessFailure(error);}
    const url = new URL(request.url);
    // Pages advanced mode routes static requests through this Worker too.
    // Vinext's SSR router does not serve the client graph in ASSETS. Without
    // this dispatch the SSR loading screen never hydrates into the login form.
    const publicAsset=isPublicAsset(url.pathname);
    if(publicAsset){
      if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
      return env.ASSETS.fetch(request);
    }
    const boundaryPath=url.pathname.replace(/\/+$/,'')||'/';
    const access=LOCKED_API_POLICY[boundaryPath];
    if(access==='mode'||access==='member'||access==='stock'&&!(boundaryPath==='/api/stock'&&request.method==='POST')){
      const response=readOnlyApiMethod(request);
      if(response)return response;
    }
    if(boundaryPath.startsWith('/api/')||boundaryPath==='/admin'){
      const denied=await checkLockedRequest(request,boundaryPath==='/admin'?'admin':undefined);
      if(denied)return denied;
    }
    if(boundaryPath.startsWith('/internal/')||boundaryPath==='/mcp'||['/api/admin/data-update','/api/admin/writer-diagnostics','/api/data-refresh','/api/consistency-audit'].includes(boundaryPath))return jsonUtf8({error:'此測試站不提供資料更新',errorCode:'LOCKED_V2_OPERATION_DISABLED',autoRetry:false},{status:503,headers:{'Cache-Control':'private, no-store'}});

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

    return handler.fetch(request, env, ctx);
  },
};

// Keep all admission, HMAC and accounting decisions in the original handler.
export default {
  ...worker,
  async fetch(request:Request, env:Env, ctx:ExecutionContext) {
    return withLockedRequest(request,async()=>secureResponse(request,await worker.fetch(request,env,ctx)));
  },
};
