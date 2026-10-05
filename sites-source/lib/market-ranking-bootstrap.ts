import { anomalySnapshotFromStock } from './institutional-canonical';
import { ANOMALY_VERSION } from './institutional-anomaly';
import { toChipRows } from './institutional';
import { invalidateAnomalySummary } from './institutional-anomaly-snapshot';
import { writeSnapshot } from './server-snapshot';

// Reuse the existing scorer and share-unit canonicalizer. Empty D1 must not
// depend on users having opened every stock or on a separate FinMind backfill.
export async function writeMarketRanking(sessions: any[], latestRows: any[], calendars?:Record<string,string[]>) {
  const ordered = [...sessions].sort((a,b) => a.date.localeCompare(b.date));
  const maps = ordered.map(day => ({
    day,
    institutional: new Map([...day.twInstitutional, ...day.tpexInstitutional].map((r: any) => [r.id, r])),
    prices: new Map([...day.twDaily.rows, ...day.tpexDaily].map((r: any) => [r.symbol, r])),
  }));
  const records: any[] = [], rows: any[] = [];
  for (const row of latestRows) {
    const chips: any[] = [], bars: any[] = [];
    for (const {day,institutional, prices} of maps) {
      const r: any = institutional.get(row.id), p: any = prices.get(row.id);
      if (!r || !p || r.date !== p.tradeDate || (calendars && !calendars[row.market==='上櫃'?'TPEx':'TWSE']?.includes(day.date))) continue;
      chips.push(...toChipRows([r], row.id));
      bars.push({date:p.tradeDate,volume:p.volume,turnoverValue:p.turnoverValue});
    }
    const s = anomalySnapshotFromStock({id:row.id,name:row.name,market:row.market,bars,chips,
      priceDataDate:row.tradeDate,chipDiagnostics:{source:'TWSE / TPEx 官方同日行情及法人報表'}});
    if (s.tradeDate !== ordered.at(-1)?.date) continue;
    records.push(...s.records);
    rows.push({...row,quoteDate:row.tradeDate,institutionalDate:s.tradeDate,anomaly:s.anomaly});
  }
  const date = ordered.at(-1)?.date || null;
  const data = {version:ANOMALY_VERSION,scoringVersion:ANOMALY_VERSION,records,rows,tradeDate:date,
    priceDataDate:date,institutionalDataDate:date,generatedAt:new Date().toISOString(),
    coverage:{eligible:rows.filter(r=>r.anomaly.institutionalAnomalyScore!==null).length,
      twse:rows.filter(r=>r.market==='上市'&&r.anomaly.institutionalAnomalyScore!==null).length,
      tpex:rows.filter(r=>r.market==='上櫃'&&r.anomaly.institutionalAnomalyScore!==null).length,
      sessions:ordered.length,unavailableReason:ordered.length<21?'官方歷史資料建置中，尚未取得 21 個交易日':null}};
  await writeSnapshot(`institutional-anomaly:summary:${ANOMALY_VERSION}:v2`,data,date);
  invalidateAnomalySummary();
  return data;
}
