import {canonical, digest, sha256, utf8, hashChain, sealManifest, EXPORT_LIMITS, MARKET_EXPORT_VERSION, PREMIUM_SOURCE_ID} from './market-export-format';

// Positive table AND column allowlist. No SELECT *, membership guard, raw jobs,
// generic snapshot enumeration, upstream fetch, or database write is imported.
type TableSpec = {name: string; columns: [string, string][]; pk: string[]; payload?: string};
const t = (name: string, columns: [string,string][], pk: string[], payload?: string): TableSpec => ({name, columns, pk, ...(payload ? {payload} : {})});
export const MARKET_TABLES = Object.freeze({
  data_snapshots: t('data_snapshots', [['key','TEXT'],['payload','TEXT'],['data_date','TEXT'],['updated_at','INTEGER']], ['key'], 'payload'),
  data_snapshot_chunks: t('data_snapshot_chunks', [['key','TEXT'],['chunk_index','INTEGER'],['payload','TEXT']], ['key','chunk_index'], 'payload'),
  etf_master: t('etf_master', [['etf_code','TEXT'],['etf_name','TEXT'],['issuer','TEXT'],['kind','TEXT'],['listed_market','TEXT'],['category','TEXT'],['benchmark','TEXT'],['strategy','TEXT'],['status','TEXT'],['source','TEXT'],['fetched_at','TEXT']], ['etf_code']),
  production_etf_universe: t('production_etf_universe', [['etf_code','TEXT'],['etf_name','TEXT'],['kind','TEXT'],['current_date','TEXT'],['previous_date','TEXT'],['current_count','INTEGER'],['previous_count','INTEGER'],['pair_status','TEXT'],['source','TEXT'],['validated_at','TEXT']], ['etf_code']),
});
type ReadStatement = {bind(...values: any[]): ReadStatement; first<T = any>(): Promise<T|null>; all<T = any>(): Promise<{results?: T[]}>};
export type ReadDB = {prepare(sql: string): ReadStatement};
type Part = {table: keyof typeof MARKET_TABLES; where: string; args: any[]; count: number};
type State = {header: any; parts: Part[]; part: number; after: any[]|null; active: {key: any[]; offset: number; fingerprint: string}|null; rows: number; chunks: number; chain: string; expires: number; pin: any|null};
const q = (name: string) => '"' + name + '"'; // identifiers ONLY originate in MARKET_TABLES
const knownDate = (v: string|null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v + 'T00:00:00Z').toISOString().slice(0,10) === v;
const hot = /^(0050|0056|00878|00919|006208|00713|00929|00980A|00981A|00982A)$/;
export function allowedPublishedKey(dataset: string, key: string) {
  if (dataset === 'official-quotes') return /^official-price-day:(TWSE|TPEx):\d{4}-\d{2}-\d{2}$/.test(key) && knownDate(key.slice(-10));
  if (dataset === 'institutional-snapshot') return key === 'institutional-history:official-v1' || /^institutional-history:market:(TWSE|TPEx):\d{4}-\d{2}-\d{2}$/.test(key) && knownDate(key.slice(-10));
  if (dataset === 'etf-holdings') return key.startsWith('etf:holdings:') && hot.test(key.slice('etf:holdings:'.length));
  if (dataset === 'market-derived') return /^(market-heatmap:|market-flow:(summary|history):)[a-zA-Z0-9:._-]{1,180}$/.test(key);
  return false;
}
function b64(text: string) { return btoa(String.fromCharCode(...utf8(text))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); }
function unb64(text: string) { return new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')),x=>x.charCodeAt(0))); }
async function mac(secret: string, text: string) {
  const key = await crypto.subtle.importKey('raw',utf8(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC',key,utf8('market-readonly-export-v1\n'+text)))].map(x=>x.toString(16).padStart(2,'0')).join('');
}
async function ticket(state: State, secret: string) {
  const text=b64(canonical(state));
  if(text.length > EXPORT_LIMITS.cursorBytes) throw Error('EXPORT_CURSOR_LIMIT');
  return text + '.' + await mac(secret,text);
}
async function unticket(text: string, secret: string): Promise<State> {
  if(text.length > EXPORT_LIMITS.cursorBytes+65 || !/^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(text)) throw Error('EXPORT_CURSOR_INVALID');
  const [encoded, signature]=text.split('.'), expected=await mac(secret,encoded);
  let diff=0; for(let i=0;i<64;i++) diff |= expected.charCodeAt(i)^signature.charCodeAt(i);
  if(diff) throw Error('EXPORT_CURSOR_INVALID');
  const state=JSON.parse(unb64(encoded));
  if(state.expires<Date.now() || state.header?.sourceSiteId!==PREMIUM_SOURCE_ID) throw Error('EXPORT_CURSOR_EXPIRED');
  return state;
}
async function schema(db: ReadDB, parts: Part[]) {
  const result=[];
  for(const name of [...new Set(parts.map(p=>p.table))]) {
    const spec=MARKET_TABLES[name];
    const actual=(await db.prepare('PRAGMA table_info('+q(name)+')').all<any>()).results||[];
    if(canonical(actual.map(r=>[r.name,r.type.toUpperCase()]))!==canonical(spec.columns) || canonical(actual.filter(r=>r.pk).sort((a,b)=>a.pk-b.pk).map(r=>r.name))!==canonical(spec.pk)) throw Error('EXPORT_SCHEMA_CHANGED');
    const ddl=(await db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").bind(name).first<any>())?.sql;
    if(typeof ddl!=='string'||utf8(ddl).length>4096||/\b(?:REFERENCES|FOREIGN)\b/i.test(ddl)) throw Error('EXPORT_SCHEMA_CHANGED');
    result.push({table:name,columns:spec.columns,primaryKey:spec.pk,ddl});
  }
  return result;
}
async function pointer(db: ReadDB,key: string) {
  return db.prepare("SELECT key,data_date,updated_at,length(CAST(payload AS BLOB)) AS bytes,CASE WHEN substr(payload,1,8)='@chunks:' AND length(payload)<=1024 THEN payload ELSE NULL END AS pointer FROM data_snapshots WHERE key=?").bind(key).first<any>();
}
async function start(db: ReadDB, params: URLSearchParams, secret: string) {
  if([...params.keys()].some(k=>!['action','dataset','key','date','market'].includes(k))) throw Error('EXPORT_REQUEST_INVALID');
  const dataset=params.get('dataset')||'',key=params.get('key')||'',date=params.get('date'),market=params.get('market');
  let parts: Part[]=[],pin:any=null,effectiveTradeDate:string|null=null;
  if(allowedPublishedKey(dataset,key)) {
    pin=await pointer(db,key);
    if(!pin || !knownDate(pin.data_date)) throw Error('EXPORT_PUBLISHED_SNAPSHOT_MISSING');
    effectiveTradeDate=pin.data_date;
    parts.push({table:'data_snapshots',where:'key=?',args:[key],count:0});
    if(pin.pointer) {
      const match=/^@chunks:(.+):(\d+)$/.exec(pin.pointer);
      if(!match || Number(match[2])<1 || Number(match[2])>EXPORT_LIMITS.rows || match[1]===key) throw Error('EXPORT_GENERATION_INVALID');
      // Old mutable '@chunks:N' storage cannot be exported as a pinned generation.
      parts.push({table:'data_snapshot_chunks',where:'key=?',args:[match[1]],count:Number(match[2])});
      const bounds=await db.prepare('SELECT MIN(chunk_index) AS low,MAX(chunk_index) AS high FROM data_snapshot_chunks WHERE key=?').bind(match[1]).first<any>();
      if(bounds?.low!==0||bounds?.high!==Number(match[2])-1) throw Error('EXPORT_GENERATION_INVALID');
    }
  } else if(dataset==='etf-master' && !key && !date && !market) {
    parts=[{table:'etf_master',where:'status=?',args:['listed'],count:0}];
  } else if(dataset==='etf-production-universe' && !key && !date && !market) {
    parts=[{table:'production_etf_universe',where:'pair_status=?',args:['complete'],count:0}];
  } else throw Error('EXPORT_DATASET_NOT_ALLOWED');
  for(const p of parts) {
    const n=Number((await db.prepare('SELECT COUNT(*) AS n FROM '+q(p.table)+' WHERE '+p.where).bind(...p.args).first<any>())?.n);
    if(!Number.isSafeInteger(n)||n<1||n>EXPORT_LIMITS.rows||p.count&&n!==p.count) throw Error('EXPORT_ROW_COUNT_INVALID');
    p.count=n;
  }
  const schemas=await schema(db,parts),now=Date.now();
  const snapshotVersion=await digest({pin,parts,observedAt:now});
  const header={protocol:MARKET_EXPORT_VERSION,sourceSiteId:PREMIUM_SOURCE_ID,binding:'DB',dataset,snapshotVersion,effectiveTradeDate,schema:schemas,schemaHash:await digest(schemas),expectedRecordCount:parts.reduce((n,p)=>n+p.count,0),exportTimestamp:new Date(now).toISOString(),exportId:crypto.randomUUID(),consistency:'unverified',consistencyReason:'No database snapshot transaction or immutable-generation retention lease. Counts and publication pointers are checked; cross-request content immutability is not guaranteed.',scope:'public-market-only; not a complete D1 backup',recordUnit:'exported storage rows; not underlying quote/holding count',writerSafetyGateSatisfied:false};
  const state:State={header,parts,part:0,after:null,active:null,rows:0,chunks:0,chain:'',expires:now+EXPORT_LIMITS.lifetimeMs,pin};
  return {kind:'start',header,nextCursor:await ticket(state,secret)};
}
async function checkPointer(db:ReadDB,state:State) {
  if(state.pin && canonical(await pointer(db,state.pin.key))!==canonical(state.pin)) throw Error('EXPORT_PUBLISHED_VERSION_CHANGED');
}
function seek(spec:TableSpec,values:any[]) {
  const clauses:string[]=[],args:any[]=[];
  for(let i=0;i<spec.pk.length;i++) {
    clauses.push('('+spec.pk.slice(0,i).map(c=>q(c)+'=?').concat(q(spec.pk[i])+'>?').join(' AND ')+')');
    args.push(...values.slice(0,i+1));
  }
  return {sql:'('+clauses.join(' OR ')+')',args};
}
async function step(db:ReadDB,state:State,secret:string) {
  await checkPointer(db,state);
  if(state.chunks>=EXPORT_LIMITS.chunks) throw Error('EXPORT_CHUNK_LIMIT');
  // At most two tables in a single selected dataset; one row fragment per call.
  for(let attempts=0;attempts<3;attempts++) {
    const p=state.parts[state.part];
    if(!p) {
      for(const part of state.parts) {
        const n=(await db.prepare('SELECT COUNT(*) AS n FROM '+q(part.table)+' WHERE '+part.where).bind(...part.args).first<any>())?.n;
        if(n!==part.count) throw Error('EXPORT_SOURCE_CHANGED');
      }
      if(state.rows!==state.header.expectedRecordCount) throw Error('EXPORT_ROW_COUNT_INVALID');
      await checkPointer(db,state);
      const manifest=await sealManifest({...state.header,recordCount:state.rows,chunkCount:state.chunks,chunkSha256:{algorithm:'sha256-chain-v1',root:state.chain},completedAt:new Date().toISOString()});
      return {kind:'complete',manifest,nextCursor:null};
    }
    const spec=MARKET_TABLES[p.table],offset=state.active?.offset||0;
    let where=p.where,args=[...p.args];
    if(state.active) {where+=' AND '+spec.pk.map(c=>q(c)+'=?').join(' AND ');args.push(...state.active.key);}
    else if(state.after) {const s=seek(spec,state.after);where+=' AND '+s.sql;args.push(...s.args);}
    const fields=spec.columns.filter(([c])=>c!==spec.payload);
    const scalarSize=fields.map(([c])=>'COALESCE(length(CAST('+q(c)+' AS BLOB)),0)').join('+');
    const columns=fields.map(([c])=>'CASE WHEN ('+scalarSize+')<='+EXPORT_LIMITS.scalarBytes+' THEN '+q(c)+' ELSE NULL END AS '+q(c)).join(',');
    const payload=spec.payload ? ',length(CAST('+q(spec.payload)+' AS BLOB)) AS _bytes,hex(substr(CAST('+q(spec.payload)+' AS BLOB),'+(offset+1)+','+EXPORT_LIMITS.fragmentBytes+')) AS _hex' : '';
    const sql='SELECT '+columns+',('+scalarSize+') AS _scalarBytes'+payload+' FROM '+q(p.table)+' WHERE '+where+' ORDER BY '+spec.pk.map(q).join(',')+' LIMIT 1';
    const row=await db.prepare(sql).bind(...args).first<any>();
    if(!row) {
      if(state.active) throw Error('EXPORT_SOURCE_CHANGED');
      state.part++;state.after=null;continue;
    }
    if(row._scalarBytes>EXPORT_LIMITS.scalarBytes) throw Error('EXPORT_SCALAR_LIMIT');
    const values=Object.fromEntries(fields.map(([c])=>[c,row[c]])),pk=spec.pk.map(c=>row[c]);
    const total=spec.payload ? row._bytes : null;
    if(total!==null&&(!Number.isSafeInteger(total)||total<0||total>EXPORT_LIMITS.fragmentBytes*EXPORT_LIMITS.chunks)) throw Error('EXPORT_PAYLOAD_LIMIT');
    const fingerprint=await digest({values,total});
    if(state.active&&state.active.fingerprint!==fingerprint) throw Error('EXPORT_SOURCE_CHANGED');
    const hex=spec.payload&&total!==null?row._hex:null,bytes=hex===null?0:hex.length/2;
    if(hex!==null && (bytes!==Math.min(EXPORT_LIMITS.fragmentBytes,total-offset)||!Number.isInteger(bytes))) throw Error('EXPORT_FRAGMENT_INVALID');
    const complete=total===null||offset+bytes===total;
    const chunk={exportId:state.header.exportId,index:state.chunks,table:p.table,key:pk,fields:values,payload:spec.payload?{column:spec.payload,offsetBytes:offset,totalBytes:total,byteLength:bytes,hex}:null,rowComplete:complete};
    const text=canonical(chunk),hash=await sha256(text);
    state.chunks++;state.chain=await hashChain(state.chain,hash);
    if(complete) {state.rows++;state.after=pk;state.active=null;} else state.active={key:pk,offset:offset+bytes,fingerprint};
    if(state.rows>state.header.expectedRecordCount) throw Error('EXPORT_SOURCE_CHANGED');
    await checkPointer(db,state);
    return {kind:'chunk',chunk,byteLength:utf8(text).length,sha256:hash,nextCursor:await ticket(state,secret)};
  }
  throw Error('EXPORT_STATE_INVALID');
}

export type ExportRuntime = {siteId:string;upstream?:string;enabled?:string;adminIds?:string;secret?:string;db?:ReadDB};
let running=0;
export async function marketReadonlyExport(request:Request,runtime:ExportRuntime):Promise<Response> {
  const started=performance.now();
  let claimed=false;
  let dataset='unknown',exportId:string|null=null,rows=0,chunks=0;
  const response=(body:any,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store, private','Pragma':'no-cache','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"}});
  try {
    if(runtime.siteId!==PREMIUM_SOURCE_ID||runtime.upstream) return response({error:'EXPORT_SOURCE_ONLY'},403);
    if(runtime.enabled!=='1') return response({error:'EXPORT_DISABLED'},403);
    // The platform authenticates this stable Site-scoped ID. Email, cookies,
    // dispatch token, query parameters, and a guessed URL cannot grant this role.
    const id=request.headers.get('oai-authenticated-user-id'),ids=(runtime.adminIds||'').split(',').map(x=>x.trim()).filter(Boolean);
    if(!id||!ids.includes(id)||!runtime.secret) return response({error:'EXPORT_UNAUTHORIZED'},403);
    if(request.method!=='GET') return response({error:'EXPORT_METHOD_NOT_ALLOWED'},405);
    const url=new URL(request.url),origin=request.headers.get('origin');
    if(origin&&origin!==url.origin||request.headers.get('sec-fetch-site')==='cross-site') return response({error:'EXPORT_UNAUTHORIZED'},403);
    if(running>=1) return response({error:'EXPORT_BUSY'},429);
    running++;claimed=true;
    if(utf8(request.url).length>EXPORT_LIMITS.requestBytes||!runtime.db) throw Error('EXPORT_REQUEST_INVALID');
    const params=url.searchParams,action=params.get('action');
    if([...new Set(params.keys())].some(k=>params.getAll(k).length!==1)) throw Error('EXPORT_REQUEST_INVALID');
    let result:any;
    if(action==='start') {const requested=params.get('dataset')||'';dataset=['official-quotes','institutional-snapshot','etf-holdings','market-derived','etf-master','etf-production-universe'].includes(requested)?requested:'unknown';result=await start(runtime.db,params,runtime.secret);exportId=result.header.exportId;}
    else if(action==='next'&&params.size===2&&params.has('cursor')) {const state=await unticket(params.get('cursor')!,runtime.secret);dataset=state.header.dataset;exportId=state.header.exportId;result=await step(runtime.db,state,runtime.secret);rows=state.rows;chunks=state.chunks;}
    else throw Error('EXPORT_REQUEST_INVALID');
    // Fixed operation budget; no background continuation or automatic retry.
    if(performance.now()-started>EXPORT_LIMITS.wallMs) throw Error('EXPORT_OPERATION_BUDGET');
    console.info('market_export_batch',{dataset,exportId,rows,chunks,status:result.kind,wallMs:Math.round(performance.now()-started)});
    return response(result);
  } catch(error) {
    const message=error instanceof Error?error.message:'';
    const reason=/^EXPORT_[A-Z_]+$/.test(message)?message:'EXPORT_READ_FAILED';
    console.warn('market_export_error',{exportId,reason,rows,chunks});
    return response({error:reason},reason==='EXPORT_DATASET_NOT_ALLOWED'||reason==='EXPORT_REQUEST_INVALID'?400:409);
  } finally {if(claimed)running--;}
}
