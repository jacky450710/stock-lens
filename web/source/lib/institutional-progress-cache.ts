/** Verified public market rows only. Best-effort edge cache, not D1/KV or durable job storage. */
import {assertInstitutionalShares} from './institutional-units';
import {validDate} from './data-integrity';
type Row={id:string;market:string;date:string;source:string;fetchedAt:string;foreign:number;trust:number;dealer:number;total:number;[key:string]:unknown};
const protocol='institutional-progress-v67',historyTTL=6*3600000,latestTTL=900000;
const memory=new Map<string,Row[]>();
const key=(symbol:string,market:string,through:string)=>'https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/__institutional-progress/v67/'+encodeURIComponent(market)+'/'+symbol+'/'+through;
const digest=async(rows:Row[])=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(rows)))),v=>v.toString(16).padStart(2,'0')).join('');
function checked(rows:Row[],symbol:string,market:string,through:string){
 if(!Array.isArray(rows)||rows.length>60)throw Error('INSTITUTIONAL_PROGRESS_INVALID');
 const seen=new Set<string>();
 for(const row of rows){assertInstitutionalShares(row);if(row.id!==symbol||row.market!==market||!row.source||!validDate(row.date)||row.date>through||seen.has(row.date)||!Number.isFinite(Date.parse(row.fetchedAt))||Date.parse(row.fetchedAt)>Date.now()+5000)throw Error('INSTITUTIONAL_PROGRESS_INVALID');seen.add(row.date);}
 return rows.filter(row=>Date.now()-Date.parse(row.fetchedAt)<(row.date===through?latestTTL:historyTTL));
}
function remember(cacheKey:string,rows:Row[]){if(memory.size>=16&&!memory.has(cacheKey))memory.delete(memory.keys().next().value!);memory.set(cacheKey,rows);}
async function cacheText(response:Response){
 const reader=response.body?.getReader();if(!reader)throw Error('INSTITUTIONAL_PROGRESS_INVALID');
 const chunks:Uint8Array[]=[];let length=0;const deadline=Date.now()+1000;
 try{for(;;){let timer:ReturnType<typeof setTimeout>|undefined;const part=await Promise.race([reader.read(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('INSTITUTIONAL_PROGRESS_TIMEOUT')),Math.max(0,deadline-Date.now()));})]).finally(()=>clearTimeout(timer));if(part.done)break;length+=part.value.byteLength;if(length>250000)throw Error('INSTITUTIONAL_PROGRESS_TOO_LARGE');chunks.push(part.value);}}finally{void reader.cancel().catch(()=>{});}
 const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}
export async function readInstitutionalProgress(symbol:string,market:string,through:string):Promise<Row[]>{
 if(!/^\d{4}$/.test(symbol)||!['上市','上櫃'].includes(market)||!validDate(through))throw Error('INSTITUTIONAL_PROGRESS_IDENTITY_INVALID');
 const cacheKey=key(symbol,market,through),edge=(globalThis as {caches?:{default?:Cache}}).caches?.default;
 const hit=memory.get(cacheKey);if(hit)return checked(hit,symbol,market,through);
 if(edge)try{const response=await edge.match(cacheKey);if(response){if(Number(response.headers.get('content-length'))>250000)throw Error('INSTITUTIONAL_PROGRESS_TOO_LARGE');const text=await cacheText(response);if(new TextEncoder().encode(text).length>250000)throw Error('INSTITUTIONAL_PROGRESS_TOO_LARGE');const saved=JSON.parse(text);if(saved.protocol!==protocol||saved.symbol!==symbol||saved.market!==market||saved.through!==through||saved.contentHash!==await digest(saved.rows))throw Error('INSTITUTIONAL_PROGRESS_INVALID');const rows=checked(saved.rows,symbol,market,through);remember(cacheKey,rows);return rows;}}catch{/* Optional cached evidence never bypasses upstream validation. */}
 return [];
}
export async function retainInstitutionalProgress(symbol:string,market:string,through:string,incoming:Row[]){
 const old=await readInstitutionalProgress(symbol,market,through),rows=new Map(old.map(row=>[row.date,row]));
 for(const row of checked(incoming,symbol,market,through)){const previous=rows.get(row.date);if(previous&&['foreign','trust','dealer','total','source'].some(k=>previous[k]!==row[k]))throw Error('INSTITUTIONAL_DUPLICATE_DATE_CONFLICT');rows.set(row.date,row);}
 const retained=[...rows.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(-60),cacheKey=key(symbol,market,through);remember(cacheKey,retained);
 const edge=(globalThis as {caches?:{default?:Cache}}).caches?.default;
 if(edge)try{await edge.put(cacheKey,new Response(JSON.stringify({protocol,symbol,market,through,rows:retained,contentHash:await digest(retained)}),{headers:{'Content-Type':'application/json','Cache-Control':'max-age=21600'}}));}catch{/* Eviction/unavailability does not justify any D1 mutation. */}
 return retained;
}
