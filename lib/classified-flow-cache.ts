import {readSnapshot,writeSnapshot} from './server-snapshot';
import {CLASSIFICATION_VERSION} from './market-themes';
import {reclassifyRows} from './classification-snapshot';
import {MARKET_RECORD_VERSION} from './canonical-market';
import {buildSectorSnapshots} from './sector-snapshot';
import {readAnomalySummary} from './institutional-anomaly-snapshot';
async function withAnomalies(stored:any,mode:string){if(!stored)return stored;if(mode!=='history')return {...stored,data:{...stored.data,anomalies:[]}};const s=await readAnomalySummary();return {...stored,data:{...stored.data,anomalies:s.rows,anomalyCoverage:s.coverage,anomalyVersion:s.version}}}
export async function readClassifiedFlow(mode:string){
 const key=`market-flow:${mode}:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2:anomaly-v1:leaders-v2`,current=await readSnapshot<any>(key);if(current){const replay=(current.data.replay||[]).map((d:any)=>({...d,rows:reclassifyRows(d.rows||[])}));return withAnomalies({...current,data:{...current.data,rows:reclassifyRows(current.data.rows||[]),replay,sectorFrames:replay.length?buildSectorSnapshots(replay):current.data.sectorFrames}},mode);}
 const legacy=await readSnapshot<any>(`market-flow:${mode}:2026-09-09-v2:${MARKET_RECORD_VERSION}:freshness-v2:anomaly-v1`);if(!legacy)return null;
 const replay=(legacy.data.replay||[]).map((d:any)=>({...d,rows:reclassifyRows(d.rows||[])}));
 const data={...legacy.data,rows:reclassifyRows(legacy.data.rows||[]),replay,sectorFrames:buildSectorSnapshots(replay),classificationVersion:CLASSIFICATION_VERSION,historyComplete:replay.length>=10,classificationGeneratedAt:new Date().toISOString()};
 await writeSnapshot(key,data,legacy.dataDate);return withAnomalies({...legacy,data},mode);
}
