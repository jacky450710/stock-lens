// Read-only requests: bounded isolate-local replay rejection, no D1/KV writes.
// This does not claim cross-isolate exactly-once delivery. The signed 30-second
// validity window still applies when the Worker restarts or changes isolate.
const seen=new Map<string,number>();
export function claimReaderNonce(client:string,nonce:string,time:number,now=Date.now()){
 for(const [key,expires] of seen)if(expires<now)seen.delete(key);
 const key=client+':'+nonce;
 if(seen.has(key))return 'replay';
 if(seen.size>=4096)return 'capacity';
 seen.set(key,time+30000);return 'accepted';
}
