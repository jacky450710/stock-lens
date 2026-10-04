import {ANOMALY_VERSION} from './institutional-anomaly';
import {anomalySnapshotFromStock,canonicalFromStock} from './institutional-canonical';
import {readSnapshot,writeSnapshot,snapshotKeys} from './server-snapshot';
const prefix=`institutional-anomaly:${ANOMALY_VERSION}:stock:`;
const memory=new Map<string,any>(), pending=new Map<string,Promise<any>>();
let listing:{at:number,data:any}|null=null;
export async function stockAnomalySnapshot(data:any){
 const input=canonicalFromStock(data),text=JSON.stringify({symbol:input.symbol,days:input.days,version:ANOMALY_VERSION});
 const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(v=>v.toString(16).padStart(2,'0')).join('');
 const key=prefix+input.symbol,cached=memory.get(key);if(cached?.inputRevision===hash)return cached;
 const requestKey=key+':'+hash;if(pending.has(requestKey))return pending.get(requestKey);
 const task=(async()=>{const stored=await readSnapshot<any>(key);if(stored?.data?.inputRevision===hash){memory.set(key,stored.data);return stored.data}
 const result={...anomalySnapshotFromStock(data),inputRevision:hash};
 await writeSnapshot(key,result,result.tradeDate);memory.set(key,result);listing=null;return result;})();
 pending.set(requestKey,task);try{return await task}finally{pending.delete(requestKey)}
}
export async function attachAnomaly(data:any){
 const s=await stockAnomalySnapshot(data);
 return {...data,institutionalAnomaly:s.anomaly,institutionalAnomalies:s.records,anomalyVersion:s.version,anomalyGeneratedAt:s.generatedAt,anomalyInstitutionalDataDate:s.tradeDate};
}
export function invalidateAnomalySummary(){listing=null}
export async function readAnomalySummary(force=false){
 if(!force&&listing&&Date.now()-listing.at<60000)return listing.data;
 if(!force){const cached=await readSnapshot<any>(`institutional-anomaly:summary:${ANOMALY_VERSION}:v2`);if(cached){listing={at:Date.now(),data:cached.data};return cached.data}return {version:ANOMALY_VERSION,records:[],rows:[],tradeDate:null,status:'SNAPSHOT_NOT_READY'}}
 const keys=await snapshotKeys(prefix),snapshots:any[]=[];
 for(let i=0;i<keys.length;i+=8){const results=await Promise.all(keys.slice(i,i+8).map(k=>readSnapshot<any>(k)));for(const r of results)if(r?.data)snapshots.push(r.data)}
 const tradeDate=snapshots.map(s=>s.tradeDate).filter(Boolean).sort().at(-1)??null;
 const selected=snapshots.filter(s=>s.tradeDate===tradeDate),records=selected.flatMap(s=>s.records);
 const rows=selected.map(s=>({id:s.symbol,name:s.name,market:s.market,quoteDate:s.priceDataDate,institutionalDate:s.tradeDate,changePct:null,anomaly:s.anomaly}));
 const historyCounts={twse:snapshots.filter(s=>s.market==='上市').reduce((n,s)=>n+(s.canonicalDays?.length||0),0),tpex:snapshots.filter(s=>s.market==='上櫃').reduce((n,s)=>n+(s.canonicalDays?.length||0),0)};
 const data={version:ANOMALY_VERSION,scoringVersion:ANOMALY_VERSION,priceDataDate:selected.map(s=>s.priceDataDate).filter(Boolean).sort().at(-1)??null,institutionalDataDate:tradeDate,historyCounts,tradeDate,generatedAt:selected.map(s=>s.generatedAt).sort().at(-1)??null,records,rows,coverage:{snapshots:snapshots.length,currentDateStocks:selected.length,eligible:rows.filter(r=>r.anomaly.institutionalAnomalyScore!==null).length,twse:rows.filter(r=>r.market==='上市'&&r.anomaly.institutionalAnomalyScore!==null).length,tpex:rows.filter(r=>r.market==='上櫃'&&r.anomaly.institutionalAnomalyScore!==null).length,institutionalDate:tradeDate,unavailableReason:records.some(r=>r.anomalyScore!==null)?null:'目前資料不足，無法計算異常分數'}};
 const previous=force?await readSnapshot<any>(`institutional-anomaly:summary:${ANOMALY_VERSION}:v2`):null;
 if(previous?.data?.coverage?.tpex>0&&data.coverage.tpex===0){listing={at:Date.now(),data:previous.data};return previous.data}
 await writeSnapshot(`institutional-anomaly:summary:${ANOMALY_VERSION}:v2`,data,tradeDate);
 listing={at:Date.now(),data};return data;
}
