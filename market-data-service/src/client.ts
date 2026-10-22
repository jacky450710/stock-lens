// Server-only integration boundary. Never ship READER_KEY to a browser.
import {canonical,chainNext,EMPTY_CHAIN,LIMITS,sha256} from './format';
import {signingMessage} from './auth';
export async function signedHeaders(key:string,role:'admin'|'reader'|'updater'|'ci-reader'|'ci-updater',method:string,path:string,body='') {
  const timestamp=String(Math.floor(Date.now()/1000)), nonce=crypto.randomUUID();
  const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=new Uint8Array(await crypto.subtle.sign('HMAC',k,new TextEncoder().encode(signingMessage(method,path,timestamp,nonce,await sha256(body)))));
  return {'x-key-id':role,'x-timestamp':timestamp,'x-nonce':nonce,'x-signature':Array.from(signature,n=>n.toString(16).padStart(2,'0')).join(''),'content-type':'application/json'};
}
export async function readCompatibleSnapshot(base:string,key:string,date:string,options:{fixture?:boolean;fetch?:typeof fetch;role?:'reader'|'ci-reader'}={}) {
  const request=options.fetch||fetch, rows:any[]=[]; let cursor:number|null=0, version='',root='',publishedAt='',chain=EMPTY_CHAIN,total=0,metadata:any;
  while(cursor!==null) {
    const path='/v1/snapshot?'+new URLSearchParams({key:`official-price-day:TWSE:${date}`,cursor:String(cursor),...(version?{version}:{}),...(options.fixture?{provenance:'fixture'}:{})});
    const res=await request(new URL(path,base),{headers:await signedHeaders(key,options.role||'reader','GET',path),signal:AbortSignal.timeout(10_000)});
    if(!res.ok) throw Error(`READER_HTTP_${res.status}`);
    const page:any=await res.json();
    if(page.protocol!=='stock-lens-market-reader-v1'||page.dataDate!==date||page.cursor!==cursor||!Array.isArray(page.records)||!page.records.length||page.records.length>LIMITS.readerPage) throw Error('READER_PAGE_INVALID');
    if(!version) {version=page.generation;root=page.rootHash;total=page.totalCount;publishedAt=page.updatedAt;metadata=page.metadata;}
    if(page.generation!==version||page.rootHash!==root||page.totalCount!==total||total<1||total>LIMITS.maxRows) throw Error('READER_VERSION_INVALID');
    for(const record of page.records) {
      if(record.ordinal!==rows.length||await sha256(canonical(record.row))!==record.sha256) throw Error('READER_ROW_INVALID');
      chain=await chainNext(chain,record.sha256);rows.push(record.row);
    }
    if(rows.length>total||page.nextCursor!==null&&page.nextCursor!==rows.length) throw Error('READER_CURSOR_INVALID');
    cursor=page.nextCursor;
  }
  if(rows.length!==total||chain!==root) throw Error('READER_CHECKSUM_INVALID');
  return {data:{market:'上市',source:options.fixture?'LOCAL FIXTURE — NOT OFFICIAL':'TWSE',tradeDate:date,rows,completeness:metadata.completeness},dataDate:date,updatedAt:publishedAt,generation:version,rootHash:root};
}
