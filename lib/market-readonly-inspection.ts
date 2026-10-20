import {sourceReadonlyDatabase} from './source-readonly-database';
import hosting from '../.openai/hosting.json';
import {marketReaderEnvironment} from './site-mode';
import {readSnapshot,snapshotKeys} from './server-snapshot';
import {boundedText,checksum,WRITER_CONFIG} from './premium-batch-writer';
import {validDate,latestCompletedDate,assertSnapshotIntegrity} from './data-integrity';
import {assertPublication} from './publication-gate';
import {parseTpexPriceTable} from './official-daily';
import {normalizeTpexDay} from './institutional-tpex-history';
import {refreshMarketFlowFromSnapshots} from '../app/api/market-flow/route';
type ReadonlyDatabase={prepare(sql:string):{bind(...values:unknown[]):{first():Promise<any>};first():Promise<any>}};
const source='appgprj_6ac7d3e5dd448191a733e606cae4b7b2';
const safeError=(e:unknown)=>e instanceof Error&&/^[A-Z][A-Z0-9_: =.-]{2,100}$/.test(e.message)?e.message:'READONLY_INSPECTION_FAILED';
/** Existing owner-private /internal/data-update GET boundary remains required.
 * No lease, checkpoint, spool, audit insertion, provider retry or publication.
 */
export async function readonlyMarketInspection(request:Request){const started=performance.now();try{
 const vars=marketReaderEnvironment() as any,url=new URL(request.url);
 if(hosting.project_id!==source||vars.DATA_JOB_OWNER_PRIVATE!=='1'||vars.STOCK_LENS_MODE!=='unlocked'||vars.PREMIUM_DATA_UPSTREAM||vars.PREMIUM_READONLY_INSPECT_ENABLED!=='1')return Response.json({error:'READONLY_INSPECTION_DISABLED'},{status:503,headers:{'Cache-Control':'private, no-store'}});
 if(request.method!=='GET'||[...url.searchParams.keys()].some(k=>!['operation','dataset','date'].includes(k)))return Response.json({error:'READONLY_INSPECTION_REQUEST_INVALID'},{status:400});
 const dataset=url.searchParams.get('dataset')||'inventory',date=url.searchParams.get('date');let result:any;
 const db=sourceReadonlyDatabase(vars.DB) as ReadonlyDatabase;if(!db)throw Error('READONLY_INSPECTION_DB_UNAVAILABLE');
 if(dataset==='inventory'){
  const tables=[];for(const table of ['data_snapshots','data_snapshot_chunks','market_snapshot_jobs','trusted_market_snapshot_records']){const count=await db.prepare('SELECT COUNT(*) AS count FROM '+table).first();tables.push({table,count:Number(count?.count)});}
  const snapshots=[];
  for(const market of ['TWSE','TPEx']){const prefix='official-price-day:'+market+':',meta=await db.prepare('SELECT key,data_date,updated_at FROM data_snapshots WHERE key>=? AND key<? ORDER BY data_date DESC LIMIT 1').bind(prefix,prefix+'\uffff').first();
   if(!meta){snapshots.push({market,status:'missing'});continue;}
   const snap=await readSnapshot<any>(meta.key,true);if(!snap)throw Error('READONLY_INSPECTION_SNAPSHOT_MISSING');
   const bytes=JSON.stringify(snap.data);if(new TextEncoder().encode(bytes).byteLength>3000000)throw Error('READONLY_INSPECTION_BYTE_LIMIT');
   let rejection:string|null=null;try{assertSnapshotIntegrity(meta.key,snap.data,snap.dataDate,null);assertPublication(meta.key,snap.data,snap.dataDate,null);}catch(e){rejection=safeError(e);}
   snapshots.push({market,key:meta.key,tradeDate:snap.dataDate,source:snap.data.source,recordCount:Array.isArray(snap.data.rows)?snap.data.rows.length:null,updatedAt:snap.updatedAt,generationSha256:await checksum(snap.generation),contentSha256:await checksum(bytes),validation:rejection?'rejected':'passed',completeness:snap.data.completeness||'unspecified',stale:!!snap.dataDate&&snap.dataDate<latestCompletedDate(),rejection});
  }
  result={tables,snapshots,consistency:'unverified',backup:false};
 }else if(dataset==='price:TPEx'||dataset==='institutional:TPEx'){
  if(!date||!validDate(date)||date>latestCompletedDate())return Response.json({error:'READONLY_INSPECTION_DATE_INVALID'},{status:400});
  const target=new URL(dataset==='price:TPEx'?'https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes':'https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade');target.searchParams.set('date',date.replaceAll('-','/'));if(dataset.startsWith('institutional'))target.searchParams.set('type','Daily');target.searchParams.set('response','json');
  const headers:Record<string,string>=dataset==='price:TPEx'?{Accept:'application/json','User-Agent':'StockLensV2/2.0'}:{Accept:'application/json','User-Agent':'Mozilla/5.0 StockLensV2/2.0',Referer:target.origin+'/'};
  let response:Response;try{response=await fetch(target,{method:'GET',redirect:'manual',headers,signal:AbortSignal.timeout(8000)});}catch(e){return Response.json({dataset,requestedDate:date,sourceCalled:true,attempts:1,errorCode:(e as Error)?.name==='TimeoutError'||(e as Error)?.name==='AbortError'?'OFFICIAL_PROBE_TIMEOUT':'OFFICIAL_PROBE_NETWORK_ERROR',httpStatus:null,persisted:false},{status:502,headers:{'Cache-Control':'private, no-store'}});}
  const location=response.headers.get('location');let redirect:any=null;if(location){const next=new URL(location,target);redirect={origin:next.origin,pathname:next.pathname.split('/').map(p=>p.length>64?'[opaque]':p).join('/').slice(0,256),queryKeys:[...next.searchParams.keys()],sameOrigin:next.origin===target.origin,officialHost:next.protocol==='https:'&&next.hostname==='www.tpex.org.tw',locationSha256:await checksum(location)};}
  const contentType=response.headers.get('content-type');result={dataset,requestedDate:date,sourceCalled:true,attempts:1,requestUrl:target.href,httpStatus:response.status,contentType,redirect,followedRedirect:false};
  if(response.ok){if(!/application\/json/i.test(contentType||''))result.validation='CONTENT_TYPE_NOT_JSON';else{try{const body=JSON.parse(await boundedText(response,2000000)),rows=dataset==='price:TPEx'?parseTpexPriceTable(body,date):normalizeTpexDay(date,body).rows;result.validation=rows.length?'parsed-not-published':'empty';result.recordCount=rows.length;result.publicationValidated=false;result.responseDate=body.date||null;}catch(e){result.validation='rejected';result.errorCode=safeError(e);}}}
  await response.body?.cancel().catch(()=>{});
 }else if(dataset==='derived:market'){
  let reads=0,keyReads=0;
  const snapshotReader=async(key:string)=>{if(++reads>12)throw Error('READONLY_INSPECTION_READ_LIMIT');return readSnapshot<any>(key,true);};
  const keysReader=async(prefix:string,limit:number)=>{if(++keyReads>2)throw Error('READONLY_INSPECTION_READ_LIMIT');return snapshotKeys(prefix,Math.min(limit,1000));};
  const prepared:any=await refreshMarketFlowFromSnapshots('summary',{publish:false,snapshotReader,keysReader}),data=prepared.data;
  const rowField=Array.isArray(data.rows)?'rows':Array.isArray(data.stocks)?'stocks':null,count=rowField?data[rowField].length:null;
  const rowCountValid=count!==null&&count>=1&&count<=WRITER_CONFIG.maxRows,bytes=new TextEncoder().encode(JSON.stringify(data)).byteLength;
  let rejection:string|null=!rowCountValid?'WRITER_ROW_COUNT_INVALID':bytes>WRITER_CONFIG.maxCandidateBytes?'WRITER_CANDIDATE_TOO_LARGE':null;
  if(!rejection)try{assertSnapshotIntegrity(prepared.snapshotKey,data,data.date,null);assertPublication(prepared.snapshotKey,data,data.date,null);}catch(e){rejection=safeError(e);}
  const prior=await db.prepare('SELECT payload FROM market_snapshot_jobs WHERE id=?').bind('premium-update-v24:derived:market').first();let old:any=null;try{old=JSON.parse(prior?.payload||'null');}catch{}
  result={dataset,scope:'current-candidate-not-historical',snapshotKey:prepared.snapshotKey,effectiveDate:data.date,completeness:data.completeness,rowField,receivedCount:count,expectedMin:1,expectedMax:WRITER_CONFIG.maxRows,inputBytes:bytes,byteLimit:WRITER_CONFIG.maxCandidateBytes,rejection,snapshotReads:reads,keyQueries:keyReads,historical:{lastError:old?.lastError||null,originalCount:old?.validationEvidence?.receivedCount??null,inputPreserved:false}};
 }else return Response.json({error:'READONLY_INSPECTION_DATASET_INVALID'},{status:400});
 return Response.json({...result,persisted:false,wallTimeMs:performance.now()-started},{headers:{'Cache-Control':'private, no-store'}});
 }catch(e){return Response.json({error:safeError(e),persisted:false},{status:503,headers:{'Cache-Control':'private, no-store'}});}}
