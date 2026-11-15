// Wire format only. No database, credentials, browser storage or write services.
export const MARKET_EXPORT_VERSION = 'public-market-export-v1';
export const PREMIUM_SOURCE_ID = 'appgprj_6ac7d3e5dd448191a733e606cae4b7b2';
export const EXPORT_LIMITS = Object.freeze({fragmentBytes: 8192, scalarBytes: 8192, columns: 32, rows: 10000, chunks: 20000, cursorBytes: 14000, requestBytes: 16000, lifetimeMs: 3600000, wallMs: 5000});

export function canonical(value: any): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (typeof value === 'object' && value && [Object.prototype,null].includes(Object.getPrototypeOf(value))) {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  throw Error('EXPORT_NON_JSON_VALUE');
}
export const utf8 = (text: string) => new TextEncoder().encode(text);
export async function sha256(text: string) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(text)))].map(x => x.toString(16).padStart(2, '0')).join('');
}
export const digest = (value: any) => sha256(canonical(value));
export const hashChain = (previous: string, hash: string) => sha256(previous + ':' + hash);
export async function sealManifest(fields: Record<string, any>) { return {...fields, manifestSha256: await digest(fields)}; }
export async function verifyManifest(manifest: Record<string, any>) {
  const {manifestSha256, ...fields} = manifest;
  if (typeof manifestSha256 !== 'string' || await digest(fields) !== manifestSha256) throw Error('EXPORT_MANIFEST_HASH_MISMATCH');
  if (fields.protocol !== MARKET_EXPORT_VERSION || fields.sourceSiteId !== PREMIUM_SOURCE_ID || fields.consistency !== 'unverified') throw Error('EXPORT_MANIFEST_SCOPE_INVALID');
  return fields;
}
export async function verifyChunk(packet: any, exportId: string, index: number) {
  if (packet?.kind !== 'chunk' || packet.chunk?.exportId !== exportId || packet.chunk?.index !== index) throw Error('EXPORT_CHUNK_ORDER_INVALID');
  const text = canonical(packet.chunk);
  if (utf8(text).length !== packet.byteLength || await sha256(text) !== packet.sha256) throw Error('EXPORT_CHUNK_HASH_MISMATCH');
  const p = packet.chunk.payload;
  if (p && (p.totalBytes===null ? p.hex!==null||p.byteLength!==0||p.offsetBytes!==0 : typeof p.hex!=='string'||!/^(?:[0-9A-F]{2})*$/.test(p.hex)||p.hex.length/2!==p.byteLength||p.byteLength>EXPORT_LIMITS.fragmentBytes||p.offsetBytes<0||p.offsetBytes+p.byteLength>p.totalBytes)) throw Error('EXPORT_FRAGMENT_INVALID');
  return packet.chunk;
}
