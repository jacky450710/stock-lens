export const ETF_BACKFILL_CONFIG={timezone:'Asia/Taipei',retryMinutes:[18*60,19*60,20*60+30,22*60],batchSize:12,concurrency:3,leaseMs:10*60_000};
export function nextEtfRetry(now=Date.now()){
 const local=new Date(now+8*3600000),day=local.toISOString().slice(0,10),minute=local.getUTCHours()*60+local.getUTCMinutes();
 const next=ETF_BACKFILL_CONFIG.retryMinutes.find(m=>m>minute),base=Date.parse(day+'T00:00:00+08:00');
 return new Date(base+(next==null?86400000+ETF_BACKFILL_CONFIG.retryMinutes[0]*60000:next*60000)).toISOString();
}
