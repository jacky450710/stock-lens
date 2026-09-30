import { CLASSIFICATION_VERSION } from './market-themes.ts';
import { MARKET_RECORD_VERSION, type CanonicalMarketRecord } from './canonical-market.ts';
import { readSnapshot, readSnapshotDate, writeSnapshot } from './server-snapshot.ts';
import { readAnomalyIntelligenceV1 } from './anomaly-intelligence-reader.ts';
import { buildAnomalyRankingV1 } from './anomaly-intelligence-ranking-v1.ts';
import { matchingRankingDates, type UiAnomalyRanking } from './anomaly-ranking-cache-guard.ts';
import { FULL_RANKING_SNAPSHOT_KEY, fullRankingSnapshotV1,
  validFullRankingSnapshotV1, type FullRankingSnapshotV1 } from './full-ranking-snapshot-v1.ts';
import { captureSignalHistoryV1A } from './signal-history-ledger-v1a.ts';
import {matureSignalOutcomesV1B} from './signal-history-outcome-reader.ts';

/** Read only existing canonical snapshots and Phase 10A signals; no history or new snapshot. */
export async function readAnomalyRankingV1(timing?: Record<string,number>) {
  const intelligence = await readAnomalyIntelligenceV1(undefined,undefined,timing);
  const key = `market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`;
  const started=performance.now();
  const priceSnapshot = await readSnapshot<{ stocks: CanonicalMarketRecord[]; dataDate: string }>(key);
  if(timing)timing.rankingPriceRead=performance.now()-started;
  if (!priceSnapshot?.data?.stocks?.length || priceSnapshot.dataDate !== priceSnapshot.data.dataDate)
    throw Error('Latest canonical price snapshot unavailable');
  return buildAnomalyRankingV1(intelligence, priceSnapshot.data.stocks, priceSnapshot.data.dataDate,timing);
}

const rankingKey='anomaly-intelligence:phase10b-ranking-ui:v1';
const priceKey=`market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`;
type FullRanking=Awaited<ReturnType<typeof readAnomalyRankingV1>>;
type UiRanking=UiAnomalyRanking;

/** Exact-key read of the already captured full cohort; never invokes the ranking engine. */
export async function readFullRankingSnapshotV1():Promise<FullRankingSnapshotV1|null>{
  const [saved,institutionalDate,marketDate]=await Promise.all([
    readSnapshot<FullRankingSnapshotV1>(FULL_RANKING_SNAPSHOT_KEY),
    readSnapshotDate('institutional-ranking:canonical-daily:v1'),readSnapshotDate(priceKey),
  ]);
  return saved?.dataDate===institutionalDate && institutionalDate===marketDate &&
    validFullRankingSnapshotV1(saved?.data as FullRankingSnapshotV1,institutionalDate??'') ? saved!.data : null;
}

let pending:Promise<UiRanking>|null=null;
/** Keep only the original top 30 for the existing UI; reuse exactly Phase 10B ordering. */
export async function readAnomalyRankingForUi(timing?:Record<string,number>):Promise<UiRanking>{
  if(pending)return pending;
  pending=(async()=>{
    const [institutionalDate,marketDate,saved]=await Promise.all([
      readSnapshotDate('institutional-ranking:canonical-daily:v1'),readSnapshotDate(priceKey),
      readSnapshot<UiRanking>(rankingKey),
    ]);
    if(!institutionalDate||!marketDate||institutionalDate!==marketDate)
      throw Error('Latest institutional and price dates do not match');
    if(matchingRankingDates(saved?.data??null,institutionalDate,marketDate)&&saved?.dataDate===institutionalDate){
      if(timing)timing.cacheHit=1;
      return saved!.data;
    }
    if(timing)timing.cacheHit=0;
    const full=await readAnomalyRankingV1(timing);
    if(full.status!=='READY'||full.dataDate!==institutionalDate||full.priceDataDate!==marketDate)
      throw Error('Ranking cohort changed before snapshot was verified');
    const fullSnapshot=fullRankingSnapshotV1(full,institutionalDate);
    const ui:UiRanking={...full,buyCount:full.abnormalBuy.length,sellCount:full.abnormalSell.length,
      abnormalBuy:full.abnormalBuy.slice(0,30),abnormalSell:full.abnormalSell.slice(0,30),
      trustBuy:full.abnormalBuy.filter(row=>row.trustNet!==null&&row.trustNet>0).slice(0,30),
      trustSell:full.abnormalSell.filter(row=>row.trustNet!==null&&row.trustNet<0).slice(0,30)};
    // Date may advance while this cohort is computed. Never publish stale pointers.
    const [nowInstitutional,nowMarket]=await Promise.all([
      readSnapshotDate('institutional-ranking:canonical-daily:v1'),readSnapshotDate(priceKey)]);
    if(!matchingRankingDates(ui,nowInstitutional,nowMarket))throw Error('Ranking inputs changed before publication');
    // Persist the complete result from this same calculation before projecting Top 30.
    // The reader above never recomputes historical rankings.
    await writeSnapshot(FULL_RANKING_SNAPSHOT_KEY,fullSnapshot,fullSnapshot.dataDate);
    await captureSignalHistoryV1A();
    try{await matureSignalOutcomesV1B()}catch(e){console.error('Signal outcomes pending',e)}
    await writeSnapshot(rankingKey,ui,ui.dataDate);
    return ui;
  })();
  try{return await pending}finally{pending=null}
}
