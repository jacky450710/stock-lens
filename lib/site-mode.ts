import {env} from 'cloudflare:workers';
import {assertV2Environment} from './locked-v2-isolation';
import {DEPLOYMENT_IDENTITY} from './deployment-identity';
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
 if(String(DEPLOYMENT_IDENTITY)!=='premium-locked-v2'||mode!=='locked')throw new SiteConfigurationError();
 assertV2Environment(env);
 return mode;
}
/** Compatibility for existing guards: invalid never means unlocked. */
export const locked=()=>assertSiteConfiguration()==='locked';
