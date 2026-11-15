import {sourceRuntimeBindings} from './source-runtime-context';
import {fugleOtcDisplayAllowed} from './fugle-otc';
import {intradayLiveEnabled} from './intraday-live-gate';
import {updateDatabase} from './source-update-context';
// @ts-expect-error Baseline lacks generated Workers module declarations; the host supplies this runtime module.
import {env as rawEnv} from 'cloudflare:workers';
import {SOURCE_READER_SQL} from './source-reader-sql';

const blocked=():never=>{throw Error('SOURCE_READER_CAPABILITY_DENIED');};
const dynamicSelects=[
 /^SELECT etf_code,payload FROM etf_holdings_reports WHERE etf_code IN \(\?(?:,\?){0,79}\) ORDER BY data_date DESC$/,
 /^SELECT key FROM data_snapshots WHERE key IN \(\?(?:,\?){0,79}\)$/,
 /^SELECT v\.symbol,v\.trade_date,v\.payload FROM valuation_snapshots v WHERE v\.symbol IN \(\?(?:,\?){0,79}\) AND v\.trade_date=\(SELECT MAX\(p\.trade_date\) FROM valuation_snapshots p WHERE p\.symbol=v\.symbol AND p\.trade_date<=\?\)$/,
];
/** Applied by the Source-only build to every project cloudflare:workers import. */
export function readerDatabase(binding:any):any{
 if(!binding)return undefined;
 return Object.freeze({prepare(sql:string){
  if(typeof sql!=='string'||!SOURCE_READER_SQL.has(sql)&&!dynamicSelects.some(p=>p.test(sql)))return blocked();
  const wrap=(statement:any):any=>Object.freeze({
   bind(...args:unknown[]){return wrap(statement.bind(...args));},
   first(...args:unknown[]){return statement.first(...args);},
   all(...args:unknown[]){return statement.all(...args);},
   run:blocked,raw:blocked,
  });
  return wrap(binding.prepare(sql));
 },batch:blocked,exec:blocked,dump:blocked,withSession:blocked});
}
const runtimeKeys=new Set(['R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY','FINMIND_API_TOKEN','SOURCE_UPDATER_ENABLED','STOCK_LENS_MODE','DATA_JOB_OWNER_PRIVATE','MARKET_READER_V2_ENABLED','MARKET_READER_V2_SECRET','PREMIUM_DATA_UPSTREAM','PREMIUM_READONLY_INSPECT_ENABLED','MARKET_REMOTE_READS_ENABLED','MARKET_REMOTE_READER_KEY','MARKET_REMOTE_TWSE_DATE','MARKET_REMOTE_TWSE_ROOT','MARKET_REMOTE_TWSE_COUNT','MARKET_TWSE_DATED_READS_ENABLED','MARKET_REMOTE_LATEST_ENABLED','MARKET_INTRADAY_LIVE_ENABLED','INTRADAY_FUGLE_CONTRACT','INTRADAY_FUGLE_FALLBACK','FUGLE_OTC_DISPLAY_AUTHORIZED','FUGLE_OTC_VOLUME_CONTRACT']);
export const env=new Proxy({} as Record<string,unknown>,{get(_target,key){
 const runtime=sourceRuntimeBindings(rawEnv as unknown as Record<string,unknown>);
 if(key==='FUGLE_API_KEY')return intradayLiveEnabled(runtime as any)||fugleOtcDisplayAllowed(runtime as any)?runtime.FUGLE_API_KEY:undefined;
 // The official online Source must never dispatch the rollout market Worker.
 if(typeof key==='string'&&key.startsWith('MARKET_REMOTE_'))return undefined;
 if(key==='DB')return updateDatabase()||readerDatabase(runtime.DB);
 return typeof key==='string'&&runtimeKeys.has(key)?runtime[key]:undefined;
}});
export const waitUntil=blocked;
