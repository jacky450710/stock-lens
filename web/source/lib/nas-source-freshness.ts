import {marketReaderEnvironment} from './site-mode';
import {intradayLiveEnabled} from './intraday-live-gate';
import {createNasObjectReader,nasHash} from './nas-institutional-reader';
const errorCode=(e:unknown)=>e instanceof Error&&/^[A-Z0-9_]+$/.test(e.message)?e.message:'R2_AUDIT_READ_FAILED';
const paths=['market_latest.json','sectors_latest.json','institutional_latest.json','nas-v036/latest.json'];
const safeGeneration=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(v);
/** Fixed public market metadata only: never accepts arbitrary object keys or emits credentials. */
export async function inspectNasFreshness(read:(path:string)=>Promise<Uint8Array>,head:(path:string)=>Promise<unknown>){
 const result:any={diagnosticType:'nas-source-freshness-v1',observedAt:new Date().toISOString(),timezone:'Asia/Taipei',readOnly:true,objects:[],errors:[]};
 await Promise.all(paths.map(async path=>{try{result.objects.push({path,...await head(path) as any});}catch(e){result.objects.push({path,errorCode:errorCode(e)});}}));
 const parse=(b:Uint8Array)=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));
 try{const bytes=await read('nas-v036/latest.json'),catalog=parse(bytes);if(catalog.schemaVersion!=='nas-cloud-sync-v1'||catalog.namespace!=='nas-v036'||!Array.isArray(catalog.releases))throw Error('R2_AUDIT_CATALOG_INVALID');
 result.catalog={sha256:await nasHash(bytes),releases:catalog.releases.slice(0,5).map((r:any)=>({generationId:r.generationId,targetTradeDate:r.targetTradeDate,path:r.path,sha256:r.sha256}))};const release=catalog.releases[0];
 if(!release||!safeGeneration(release.generationId)||release.path!==`nas-v036/manifests/${release.generationId}.json`||!/^[a-f0-9]{64}$/.test(release.sha256))throw Error('R2_AUDIT_RELEASE_INVALID');
 const body=await read(release.path);if(await nasHash(body)!==release.sha256)throw Error('R2_AUDIT_MANIFEST_HASH_MISMATCH');const manifest=parse(body);if(manifest.generationId!==release.generationId||manifest.targetTradeDate!==release.targetTradeDate)throw Error('R2_AUDIT_MANIFEST_IDENTITY_MISMATCH');
 result.manifest={path:release.path,hashMatched:true,generationId:manifest.generationId,targetTradeDate:manifest.targetTradeDate,generatedAt:manifest.generatedAt||null,quality:manifest.quality,files:Object.keys(manifest.files||{}),metadata:await head(release.path)};
 result.versioned=[];for(const name of ['market_latest.json','institutional_latest.json']){const item=manifest.files?.[name],path=`nas-v036/generations/${release.generationId}/${name}`;if(!item||!['generations/'+release.generationId+'/'+name,path].includes(item.path)||!/^[a-f0-9]{64}$/.test(item.sha256)||!Number.isSafeInteger(item.bytes))throw Error('R2_AUDIT_FILE_MAPPING_INVALID');
 const bytes=await read(path);if(bytes.length!==item.bytes||await nasHash(bytes)!==item.sha256)throw Error('R2_AUDIT_FILE_HASH_MISMATCH');const doc=parse(bytes);if(doc.generationId!==release.generationId||doc.targetTradeDate!==release.targetTradeDate)throw Error('R2_AUDIT_FILE_IDENTITY_MISMATCH');
 result.versioned.push({path,hashMatched:true,metadata:await head(path),generationId:doc.generationId,targetTradeDate:doc.targetTradeDate,generatedAt:doc.generatedAt,count:doc.count,expectedDatesByMarket:doc.expectedDatesByMarket,calendarUnresolvedClosures:doc.calendarUnresolvedClosures,reportDatesByMarket:doc.reportProofs?Object.fromEntries(Object.entries(doc.reportProofs).map(([m,v]:any)=>[m,Object.keys(v).sort()])):undefined});}
 }catch(e){result.errors.push(errorCode(e));}
 // Representative rows retain real periods and missing dates; never manufacture a fresh report.
 result.institutional=[];for(const [market,symbol]of [['TWSE','2330'],['TPEx','3324']])try{const path=`institutional/${market}/${symbol.slice(0,2)}.json`,doc=parse(await read(path)),stock=doc.stocks?.find((s:any)=>s.symbol===symbol&&s.market===market);if(!stock)throw Error('R2_AUDIT_STOCK_MISSING');result.institutional.push({path,metadata:await head(path),generationId:doc.generationId,targetTradeDate:doc.targetTradeDate,symbol,market,dailyCount:stock.daily?.length,firstDate:stock.daily?.map((d:any)=>d.date).sort()[0],lastDate:stock.daily?.map((d:any)=>d.date).sort().at(-1),periods:stock.periods,calendarEvidencePendingDates:stock.calendarEvidencePendingDates});}catch(e){result.institutional.push({symbol,market,errorCode:errorCode(e)});}
 return result;
}
let cached:{at:number;task:Promise<any>}|undefined;
export function nasSourceFreshness(){if(cached&&Date.now()-cached.at<60000)return cached.task;const vars=marketReaderEnvironment() as any;
 const task=(async()=>{const intraday={liveEnabled:intradayLiveEnabled(vars),fugleKeyConfigured:!!vars.FUGLE_API_KEY,contractConfigured:vars.INTRADAY_FUGLE_CONTRACT==='lots-start-regular-v1',explicitLiveSwitch:vars.MARKET_INTRADAY_LIVE_ENABLED==='1',selectedSource:vars.INTRADAY_SOURCE==='fugle'?'fugle':'default'};
 if(!vars.R2_ACCESS_KEY_ID||!vars.R2_SECRET_ACCESS_KEY)return {diagnosticType:'nas-source-freshness-v1',readOnly:true,observedAt:new Date().toISOString(),intraday,errorCode:'R2_CREDENTIALS_MISSING'};
 const config={account:'f3daff96c8ef17ca3dc70c3ef051546e',bucket:'stock-lens-private',accessKey:String(vars.R2_ACCESS_KEY_ID),secretKey:String(vars.R2_SECRET_ACCESS_KEY)},metadata=new Map<string,any>(),capture=(path:string,r:Response)=>metadata.set(path,{httpStatus:r.status,lastModified:r.headers.get('last-modified'),etag:r.headers.get('etag'),contentLength:r.headers.get('content-length'),serverDate:r.headers.get('date')});
 const read=createNasObjectReader(config),readHead=createNasObjectReader(config,fetch,{method:'HEAD',onResponse:capture}),head=async(path:string)=>{try{await readHead(path);}catch(e){if(!metadata.has(path))throw e;}return metadata.get(path);};return {...await inspectNasFreshness(read,head),intraday};})();cached={at:Date.now(),task};return task;
}
