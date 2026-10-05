import { readSnapshot, writeSnapshot } from './server-snapshot';

const key = 'star-map:complete:v1';

export function completeStarMap(history: any) {
  const frames = history?.sectorFrames || [];
  const dates = [...new Set<string>(frames.map((frame: any) => frame.date))].sort();
  const latest = history?.replay?.at(-1);
  if (dates.length < 1 || !latest?.rows?.length ||
      dates.at(-1) !== latest.date) return null;
  return {
    date: latest.date,
    rows: latest.rows,
    replay: [latest],
    sectorFrames: frames.map((frame: any) => ({
      date: frame.date,
      kind: frame.kind,
      byMarket:frame.byMarket,
      sectors: frame.sectors.map((sector: any) => ({
        name: sector.name, major: sector.major, theme: sector.theme,
        netAmount: sector.netAmount, turnover: sector.turnover,
        positive: sector.positive, count: sector.count,
        acceleration: sector.acceleration, flows: sector.flows,
      })),
    })),
    historyComplete: true,
    historyDays: history.historyDays||dates.length,
    historyAvailability:history.historyAvailability,
    historyTradingDates:history.historyTradingDates,
    accelerationReady: dates.length>=10,
    marketCoverage: history.marketCoverage,
    officialRevision:history.officialRevision,
    warnings: history.warnings,
    checkedAt: history.checkedAt,
    dateValidation: history.dateValidation,
    source: history.source,
    fetchedAt: history.fetchedAt,
  };
}

export async function readStarMap() {
  const stored = await readSnapshot<any>(key);
  return stored?.data?.historyComplete && stored.data.sectorFrames?.length && stored.data.rows?.length
    ? stored : null;
}

export async function writeStarMap(history: any) {
  const complete = completeStarMap(history);
  if (complete) await writeSnapshot(key, complete, complete.date);
  return complete;
}
