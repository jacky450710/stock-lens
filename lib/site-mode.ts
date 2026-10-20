import {env} from 'cloudflare:workers';
import hosting from '../.openai/hosting.json';
import {DEPLOYMENT_IDENTITY,LOCKED_V2_SITE_ID} from './deployment-identity';
export type SiteMode = 'locked' | 'unlocked' | 'invalid';
export function parseSiteMode(value:unknown):SiteMode {
 return value==='locked'?'locked':value==='unlocked'?'unlocked':'invalid';
}
export class SiteConfigurationError extends Error {
 readonly status=503;
 constructor(){super('SITE_MODE_CONFIGURATION_INVALID');}
}
export function assertSiteConfiguration(): 'locked' {
 const mode=parseSiteMode((env as any).STOCK_LENS_MODE);
 const runtime=env as unknown as Record<string,string|undefined>;
 // Explicit opt-in: the old D1 path remains unchanged. Supabase requires the
 // isolated Site identity, a private gateway URL and server-only credentials.
 const d1Ready=false; // No D1 membership fallback in the V2 PostgreSQL release.
 const supabaseReady=runtime.LOCKED_V2_MEMBER_BACKEND==='supabase'
   &&runtime.LOCKED_V2_SITE_ID===LOCKED_V2_SITE_ID
   &&runtime.LOCKED_V2_MEMBER_GATEWAY_URL==='https://hjlsuzqnomxfqpskposg.supabase.co/functions/v1/locked-v2-member-gateway'
   &&!!runtime.LOCKED_V2_GATEWAY_SECRET
   &&runtime.LOCKED_V2_GATEWAY_SECRET.length>=32;
 if(DEPLOYMENT_IDENTITY!=='premium-locked-v2-candidate'||mode!=='locked'||hosting.project_id!==LOCKED_V2_SITE_ID||!(d1Ready||supabaseReady))
   throw new SiteConfigurationError();
 return mode;
}
/** Compatibility for existing guards: invalid never means unlocked. */
export const locked=()=>assertSiteConfiguration()==='locked';

/** Owner-controlled opt-in; absence never authorizes market APIs. */
export function marketReadsEnabled(){return (env as any).LOCKED_V2_MARKET_READS_ENABLED==='1';}
