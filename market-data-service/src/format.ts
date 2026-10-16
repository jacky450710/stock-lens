export const LIMITS = Object.freeze({
  batch: 10, maxBatch: 25, maxRows: 5000, maxBytes: 2_000_000,
  maxRowBytes: 32768, readerBytes: 180000,
  readerPage: 100, timeoutMs: 10_000, leaseSeconds: 30,
  adminPerMinute: 240, readerPerMinute: 120, clockSkewSeconds: 60,
});
export const EMPTY_CHAIN = '0'.repeat(64);
export function canonical(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0).map(([key,v]) => JSON.stringify(key)+':'+canonical(v)).join(',') + '}';
  throw Error('NON_CANONICAL_VALUE');
}
export const bytes = (s: string) => new TextEncoder().encode(s);
export async function sha256(s: string): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(s))), x=>x.toString(16).padStart(2,'0')).join('');
}
export const chainNext = (chain: string, rowHash: string) => sha256(chain + ':' + rowHash);
export class HttpError extends Error { constructor(public status: number, code: string) { super(code); } }
export async function boundedText(body: ReadableStream<Uint8Array> | null, limit = LIMITS.maxBytes): Promise<string> {
  if (!body) throw new HttpError(400,'BODY_MISSING');
  const reader=body.getReader(), decoder=new TextDecoder('utf-8',{fatal:true});
  let total=0, text='';
  try { for (;;) { const {done,value}=await reader.read(); if(done) break;
    total+=value.byteLength; if(total>limit) throw new HttpError(413,'BODY_LIMIT');
    text+=decoder.decode(value,{stream:true});
  } return text+decoder.decode(); } finally { await reader.cancel().catch(()=>{}); }
}
