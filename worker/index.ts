import {assertSiteConfiguration} from '../lib/site-mode';
import {checkLockedRequest,accessFailure} from '../lib/locked-request-access';
import {v2CapabilityDenied} from '../lib/locked-v2-isolation';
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
  // V2 has no scheduled work: even an accidental event must be side-effect free.
  async scheduled(){return;},
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try{assertSiteConfiguration();}catch(error){return accessFailure(error);}
    const url = new URL(request.url);
    const boundaryPath=url.pathname.replace(/\/+$/,'')||'/';
    if(boundaryPath.startsWith('/api/')||boundaryPath==='/admin'){
      const denied=await checkLockedRequest(request,boundaryPath==='/admin'?'admin':undefined);
      if(denied)return denied;
    }
    const unavailable=v2CapabilityDenied(boundaryPath);if(unavailable)return unavailable;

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

export default worker;
