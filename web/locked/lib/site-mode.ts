import {env} from 'cloudflare:workers';
import hosting from '../.openai/hosting.json';
import {DEPLOYMENT_IDENTITY,LOCKED_V2_SITE_ID} from './deployment-identity';
export type SiteMode = 'locked' | 'unlocked' | 'invalid';
export function parseSiteMode(value:unknown):SiteMode {
 return value==='locked'?'locked':value==='unlocked'?'unlocked':'invalid';
}
export type SiteConfigurationCode = 'SITE_MODE_CONFIGURATION_INVALID'|'SITE_DEPLOYMENT_ID_INVALID'|'SITE_MEMBER_BACKEND_INVALID'|'SITE_MEMBER_SITE_INVALID'|'SITE_MEMBER_ENDPOINT_INVALID'|'SITE_GATEWAY_SECRET_MISSING'|'SITE_GATEWAY_SECRET_TOO_SHORT';
export class SiteConfigurationError extends Error {
 readonly status=503;
 constructor(code:SiteConfigurationCode='SITE_MODE_CONFIGURATION_INVALID'){super(code);}
}
export function assertSiteConfiguration(): 'locked' {
 const runtime=env as unknown as Record<string,unknown>;
 let error:SiteConfigurationCode|undefined;
 if(DEPLOYMENT_IDENTITY!=='premium-locked-v2-candidate'||hosting.project_id!==LOCKED_V2_SITE_ID)error='SITE_DEPLOYMENT_ID_INVALID';
 else if(parseSiteMode(runtime.STOCK_LENS_MODE)!=='locked')error='SITE_MODE_CONFIGURATION_INVALID';
 else if(runtime.LOCKED_V2_MEMBER_BACKEND!=='supabase')error='SITE_MEMBER_BACKEND_INVALID';
 else if(runtime.LOCKED_V2_SITE_ID!==LOCKED_V2_SITE_ID)error='SITE_MEMBER_SITE_INVALID';
 else if(runtime.LOCKED_V2_MEMBER_GATEWAY_URL!=='https://hjlsuzqnomxfqpskposg.supabase.co/functions/v1/locked-v2-member-gateway')error='SITE_MEMBER_ENDPOINT_INVALID';
 else if(typeof runtime.LOCKED_V2_GATEWAY_SECRET!=='string'||!runtime.LOCKED_V2_GATEWAY_SECRET)error='SITE_GATEWAY_SECRET_MISSING';
 else if(runtime.LOCKED_V2_GATEWAY_SECRET.length<32)error='SITE_GATEWAY_SECRET_TOO_SHORT';
 if(error){console.error('LOCKED_V2_CONFIGURATION_REJECTED',{code:error});throw new SiteConfigurationError(error);}
 return 'locked';
}
/** Compatibility for existing guards: invalid never means unlocked. */
export const locked=()=>assertSiteConfiguration()==='locked';

/** Owner-controlled opt-in; absence never authorizes market APIs. */
export function marketReadsEnabled(){return (env as any).LOCKED_V2_MARKET_READS_ENABLED==='1';}

/** Server runtime configuration access for the dedicated market Reader. */
export function marketReaderEnvironment(){return env as unknown as Record<string,unknown>;}
