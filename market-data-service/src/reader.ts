import type {Env} from './types';
import {bytes,HttpError,LIMITS} from './format';
import {checkDate} from './twse';
export async function readPage(env:Env,url:URL,local:boolean) {
  const match=/^official-price-day:TWSE:(\d{4}-\d{2}-\d{2})$/.exec(url.searchParams.get('key')||'');
  if(!match) throw new HttpError(400,'READER_KEY_INVALID'); checkDate(match[1]);
  const provenance=url.searchParams.get('provenance')||'official';
  if(provenance!=='official'&&(provenance!=='fixture'||!local||env.ALLOW_FIXTURES!=='1')) throw new HttpError(403,'FIXTURE_READER_DISABLED');
  const cursor=Number(url.searchParams.get('cursor')||0),limit=Number(url.searchParams.get('limit')||LIMITS.readerPage);
  if(!Number.isInteger(cursor)||cursor<0||!Number.isInteger(limit)||limit<1||limit>LIMITS.readerPage) throw new HttpError(400,'PAGE_LIMIT');
  const version=await env.MARKET_DB.prepare('SELECT v.* FROM publications p JOIN quote_versions v ON v.id=p.version_id WHERE p.trade_date=? AND p.provenance=? AND v.status=\'published\'').bind(match[1],provenance).first<any>();
  if(!version) throw new HttpError(404,'NO_TRUSTED_PUBLISHED_SNAPSHOT');
  const requestedVersion=url.searchParams.get('version');
  if(requestedVersion&&requestedVersion!==version.id) throw new HttpError(409,'READER_VERSION_MISMATCH');
  if(cursor>version.record_count) throw new HttpError(400,'CURSOR_INVALID');
  const rows=await env.MARKET_DB.prepare('SELECT ordinal,payload,sha256 FROM quotes WHERE version_id=? AND ordinal>=? ORDER BY ordinal LIMIT ?').bind(version.id,cursor,limit).all<{ordinal:number;payload:string;sha256:string}>();
  let size=0; const page:typeof rows.results=[];
  for(const row of rows.results) {const length=bytes(row.payload).length;if(size+length>LIMITS.readerBytes)break;size+=length;page.push(row);}
  return {
    protocol:'stock-lens-market-reader-v1', dataDate:version.trade_date, updatedAt:version.published_at,
    generation:version.id, provenance, rootHash:version.root_hash, totalCount:version.record_count,
    metadata:JSON.parse(version.metadata), cursor, nextCursor:cursor+page.length<version.record_count?cursor+page.length:null,
    records:page.map(r=>({ordinal:r.ordinal,sha256:r.sha256,row:JSON.parse(r.payload)})),
  };
}
