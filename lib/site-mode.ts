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
 if(DEPLOYMENT_IDENTITY!=='premium-locked-v2-candidate'||mode!=='locked'||hosting.project_id!==LOCKED_V2_SITE_ID||!(env as any).DB)throw new SiteConfigurationError();
 return mode;
}
/** Compatibility for existing guards: invalid never means unlocked. */
export const locked=()=>assertSiteConfiguration()==='locked';

/** Owner-controlled opt-in; absence never authorizes market APIs. */
export function marketReadsEnabled(){return (env as any).LOCKED_V2_MARKET_READS_ENABLED==='1';}
