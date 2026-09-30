import {backfillTwseDay,finalizeInstitutionalHistory} from '@/lib/institutional-market-history';
import {backfillTpexDay,finalizeTpexHistory} from '@/lib/institutional-tpex-history';
import {readInstitutionalStock} from '@/lib/institutional-reader';
import {readInstitutionalRanking} from '@/lib/institutional-ranking-snapshot';
import {readSnapshot} from '@/lib/server-snapshot';
import {phase10aDiagnostic} from '@/lib/phase10a-diagnostic';
import {phase10aSignalDiagnostic} from '@/lib/phase10a-diagnostic';
import {readAnomalyIntelligenceV1} from '@/lib/anomaly-intelligence-reader';
import {CLASSIFICATION_VERSION} from '@/lib/market-themes';
import {MARKET_RECORD_VERSION, type CanonicalMarketRecord} from '@/lib/canonical-market';
import {readAnomalyRankingV1} from '@/lib/anomaly-intelligence-ranking-reader';
import {readAnomalyRankingForUi} from '@/lib/anomaly-intelligence-ranking-reader';
import {FULL_RANKING_SNAPSHOT_KEY, type FullRankingSnapshotV1} from '@/lib/full-ranking-snapshot-v1';
import {fullRankingDiagnostic} from '@/lib/full-ranking-diagnostic';
import {captureSignalHistoryV1A,signalHistorySummary} from '@/lib/signal-history-ledger-v1a';
import {matureSignalOutcomesV1B,readOutcomeSummaryV1B} from '@/lib/signal-history-outcome-reader';
export async function POST(req:Request){
 if(new URL(req.url).searchParams.get('capture')==='signal-history-v1b'){
  try{return Response.json({summaries:await matureSignalOutcomesV1B()},{headers:{'Cache-Control':'no-store'}})}
  catch(e){console.error('Signal outcomes failed',e);return Response.json({status:'OUTCOME_CAPTURE_FAILED'},{status:503})}
 }
 if(new URL(req.url).searchParams.get('capture')!=='signal-history-v1a')
  return Response.json({status:'NOT_FOUND'},{status:404});
 try{
  const {ledger,added,source}=await captureSignalHistoryV1A();
  return Response.json(signalHistorySummary(ledger,source,added),
    {headers:{'Cache-Control':'no-store'}});
 }catch(e){console.error('Signal history capture failed',e);
  return Response.json({status:'SIGNAL_HISTORY_CAPTURE_FAILED'},
    {status:503,headers:{'Cache-Control':'no-store'}});}
}
export async function GET(req:Request){
 try{const params=new URL(req.url).searchParams;
 if(params.get('diagnostic')==='signal-history-v1b')
  return Response.json(await readOutcomeSummaryV1B(params.get('date')||'2026-09-29'),{headers:{'Cache-Control':'no-store'}});
 if(params.get('diagnostic')==='full-ranking-v1'){
  const saved=await readSnapshot<FullRankingSnapshotV1>(FULL_RANKING_SNAPSHOT_KEY);
  return Response.json(saved ? fullRankingDiagnostic(saved.data,saved.dataDate,saved.chunkCount) :
    {snapshotExists:false},{headers:{'Cache-Control':'no-store'}});
 }
 if(params.get('mode')==='phase10c'){
  const started=performance.now(),timing:Record<string,number>={};
  const dataset=await readAnomalyRankingForUi(timing);
  timing.rankingDatasetRead=performance.now()-started;
  const serializeStarted=performance.now(),body=JSON.stringify(dataset);
  timing.serialization=performance.now()-serializeStarted;
  timing.totalApi=performance.now()-started;
  const metrics=Object.entries(timing).map(([key,value])=>`${key};dur=${value.toFixed(1)}`).join(', ');
  return new Response(body,{headers:{'Content-Type':'application/json; charset=utf-8',
   'Cache-Control':'no-store','Server-Timing':metrics}});
 }
 if(params.get('diagnostic')==='phase10b'){
  const dataset=await readAnomalyRankingV1();
  return Response.json({status:dataset.status,dataDate:dataset.dataDate,priceDataDate:dataset.priceDataDate,
   institutionalSource:dataset.institutionalSource,etfSource:dataset.etfSource,
   buyCount:dataset.abnormalBuy.length,sellCount:dataset.abnormalSell.length,
   topBuy:dataset.abnormalBuy.slice(0,3),topSell:dataset.abnormalSell.slice(0,3),
   control3293:dataset.abnormalBuy.find(row=>row.symbol==='3293')??null,
   control4771:dataset.abnormalSell.find(row=>row.symbol==='4771')??null,
   stale6770:dataset.abnormalBuy.concat(dataset.abnormalSell).find(row=>row.symbol==='6770')??null,
  },{headers:{'Cache-Control':'no-store'}});
 }
 if(params.get('diagnostic')==='phase10a'){
  const snapshot=await readSnapshot<any>('institutional-ranking:canonical-daily:v1');
  if(!snapshot)return Response.json({status:'SNAPSHOT_UNAVAILABLE'},{status:503,headers:{'Cache-Control':'no-store'}});
  const counts=phase10aDiagnostic(snapshot);
  const intelligence=await readAnomalyIntelligenceV1(snapshot);
  const priceKey=`market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`;
  const prices=await readSnapshot<{stocks:CanonicalMarketRecord[];dataDate:string}>(priceKey);
  return Response.json({...counts,...phase10aSignalDiagnostic(intelligence,prices?.data?.stocks??[])},{headers:{'Cache-Control':'no-store'}});
 }
 if(params.get('refresh')==='1'&&params.get('twseDate')){const date=params.get('twseDate')!;if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Date.parse(date)<Date.now()-100*86400000||Date.parse(date)>Date.now())return Response.json({error:'日期超出增量範圍'},{status:400});return Response.json(await backfillTwseDay(date),{headers:{'Cache-Control':'no-store'}})}
 if(params.get('refresh')==='1'&&params.get('twseFinalize')==='1')return Response.json(await finalizeInstitutionalHistory('TWSE'),{headers:{'Cache-Control':'no-store'}});
 if(params.get('refresh')==='1'&&params.get('tpexDate')){const date=params.get('tpexDate')!;if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Date.parse(date)<Date.now()-100*86400000||Date.parse(date)>Date.now())return Response.json({error:'日期超出增量範圍'},{status:400});return Response.json(await backfillTpexDay(date),{headers:{'Cache-Control':'no-store'}})}
 if(params.get('refresh')==='1'&&params.get('tpexFinalize')==='1')return Response.json(await finalizeTpexHistory(),{headers:{'Cache-Control':'no-store'}});
 const symbol=new URL(req.url).searchParams.get('symbol');
 if(symbol){if(!/^\d{4,6}$/.test(symbol))return Response.json({error:'股號格式錯誤'},{status:400});return Response.json(await readInstitutionalStock(symbol))}
 const refresh=new URL(req.url).searchParams.get('refresh')==='1';
 const started=performance.now(),ranking=await readInstitutionalRanking(refresh);
 return Response.json(ranking,{headers:{'Server-Timing':`snapshot;dur=${(performance.now()-started).toFixed(1)}`,'Cache-Control':'no-store'}});
 }catch(e){console.error('Anomaly snapshot read failed',e);return Response.json({status:'REQUEST_FAILED',error:'法人異常資料暫時無法取得'},{status:503})}
}
