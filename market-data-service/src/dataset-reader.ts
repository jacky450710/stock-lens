import type {Env} from './types';
import {DATASETS} from './dataset-sources';
import {HttpError,bytes,LIMITS} from './format';
export async function datasetPage(env:Env,url:URL){
 const dataset=url.searchParams.get('dataset')||'',date=url.searchParams.get('date'),cursor=Number(url.searchParams.get('cursor')||0),limit=Number(url.searchParams.get('limit')||100);
 if(!DATASETS.includes(dataset as any)||dataset==='TWSE:price'||date&&!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new HttpError(400,'DATASET_SCOPE_INVALID');
 if(!Number.isInteger(cursor)||cursor<0||!Number.isInteger(limit)||limit<1||limit>100)throw new HttpError(400,'PAGE_LIMIT');
 const version=await env.MARKET_DB.prepare("SELECT v.* FROM dataset_publications p JOIN dataset_versions v ON v.id=p.version_id WHERE p.dataset=? AND (? IS NULL OR p.trade_date=?) AND v.status='published' ORDER BY p.trade_date DESC LIMIT 1").bind(dataset,date,date).first<any>();
 if(!version)throw new HttpError(404,'NO_TRUSTED_PUBLISHED_SNAPSHOT');
 const generation=url.searchParams.get('generation');if(cursor>0&&!generation||generation&&generation!==version.id)throw new HttpError(409,'READER_VERSION_MISMATCH');
 if(cursor>=version.record_count)throw new HttpError(400,'CURSOR_INVALID');
 const raw=await env.MARKET_DB.prepare('SELECT ordinal,payload,sha256 FROM dataset_records WHERE version_id=? AND ordinal>=? ORDER BY ordinal LIMIT ?').bind(version.id,cursor,limit).all<{ordinal:number;payload:string;sha256:string}>();
 let size=0;const records=[];for(const r of raw.results){size+=bytes(r.payload).length;if(size>LIMITS.readerBytes)break;records.push({ordinal:r.ordinal,sha256:r.sha256,row:JSON.parse(r.payload)});}
 if(!records.length)throw new HttpError(422,'READER_EMPTY_PAGE');
 return {protocol:'stock-lens-dataset-reader-v1',dataset,dataDate:version.trade_date,generation:version.id,rootHash:version.root_hash,recordCount:version.record_count,metadata:JSON.parse(version.metadata),cursor,nextCursor:cursor+records.length<version.record_count?cursor+records.length:null,records};
}
/** Operational audit only; ten local/fake days cannot certify ten real automated sessions. */
export async function engineStatus(env:Env){
 const datasets=await env.MARKET_DB.prepare('SELECT dataset,trade_date,stage,fetch_attempts,last_error,created_at,updated_at,completed_at FROM dataset_jobs ORDER BY trade_date DESC,dataset LIMIT 80').all();
 const twse=await env.MARKET_DB.prepare("SELECT 'TWSE:price' AS dataset,trade_date,stage,fetch_attempts,last_error,created_at,updated_at,CASE WHEN stage='complete' THEN updated_at ELSE NULL END AS completed_at FROM jobs WHERE provenance='official' ORDER BY trade_date DESC LIMIT 20").all();
 const records=[...datasets.results,...twse.results] as any[];
 const metrics=DATASETS.map(dataset=>{const rows=records.filter(r=>r.dataset===dataset).sort((a,b)=>b.trade_date.localeCompare(a.trade_date));const recent=rows.slice(0,10),complete=recent.filter(r=>r.stage==='complete');return {dataset,latestPublishedDate:complete[0]?.trade_date??null,attemptedDates:recent.length,publishedDates:complete.length,observedSuccessRate:recent.length?complete.length/recent.length:null,rows:recent.map(r=>({...r,durationMs:r.completed_at?Date.parse(r.completed_at)-Date.parse(r.created_at):null})),calendarCoverage:'unverified',tenTradingDayAcceptance:'not-certified'};});
 return {protocol:'stock-lens-engine-status-v1',datasets:metrics,scheduleFlag:env.ENGINE_SCHEDULE_ENABLED==='1',scheduleValidUntil:env.TEST_SCHEDULE_UNTIL??null,providerRetries:{maxAttempts:16,minIntervalSeconds:900},alerts:records.filter(r=>r.last_error||r.stage==='failed').map(r=>({dataset:r.dataset,date:r.trade_date,errorCode:r.last_error,status:r.stage})).slice(0,20),commercialReady:false};
}
