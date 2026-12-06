import {env} from 'cloudflare:workers';
// The public data path reads configuration only; it never loads member records.
export const locked=()=> (env as any).STOCK_LENS_MODE==='locked';

/** Server runtime configuration access for the dedicated market Reader. */
export function marketReaderEnvironment(){return env as unknown as Record<string,unknown>;}

/** Public diagnostics contain booleans only; never credentials or secret values. */
export function sourceRuntimeReadiness(projectId:string,assetBinding:boolean){const vars=marketReaderEnvironment();const checks={sourceIdentity:projectId==='appgprj_6ac7d3e5dd448191a733e606cae4b7b2',sourceMode:vars.STOCK_LENS_MODE==='unlocked',readOnlyAdmission:vars.DATA_JOB_OWNER_PRIVATE==='1',assetBinding};return {ready:Object.values(checks).every(Boolean),checks,configured:{r2AccessKey:typeof vars.R2_ACCESS_KEY_ID==='string'&&vars.R2_ACCESS_KEY_ID.length>0,r2SecretKey:typeof vars.R2_SECRET_ACCESS_KEY==='string'&&vars.R2_SECRET_ACCESS_KEY.length>0,readerHmac:typeof vars.MARKET_READER_V2_SECRET==='string'&&vars.MARKET_READER_V2_SECRET.length>=32},writesEnabled:false};}
