import { readSnapshot, writeSnapshot } from './server-snapshot';

const key = 'star-map:complete:v2';

export function completeStarMap(history: any) {
  const frames = history?.sectorFrames || [];
  const dates = [...new Set<string>(frames.map((frame: any) => frame.date))].sort();
  const latest = history?.replay?.at(-1);
  if (!history?.historyComplete || dates.length < 10 || !latest?.rows?.length ||
      dates.at(-1) !== latest.date) return null;
  // Reuse the saved sector history, but require five observed values in each
  // window. A missing sector day is unknown, never a zero-strength day.
  const normalized = frames.map((frame: any) => ({...frame, sectors: frame.sectors.map((sector: any) => {
    const history = dates.filter(date => date <= frame.date).slice(-10);
    const values = history.map(date => frames.find((f: any) => f.date === date && f.kind === frame.kind)?.sectors.find((s: any) => s.name === sector.name));
    const strength = (s: any) => s.turnover ? s.netAmount / s.turnover * 100 : null;
    const measures = values.map((s: any) => s ? strength(s) : null);
    const valid = measures.length === 10 && measures.every((v: number|null) => v !== null && Number.isFinite(v));
    const average = (xs: number[]) => xs.reduce((a,b)=>a+b,0)/5;
    return {...sector, acceleration: valid ? average(measures.slice(5) as number[]) - average(measures.slice(0,5) as number[]) : null};
  })}));
  return {
    date: latest.date,
    rows: latest.rows,
    replay: [latest],
    sectorFrames: normalized.map((frame: any) => ({
      date: frame.date,
      kind: frame.kind,
      sectors: frame.sectors.map((sector: any) => ({
        name: sector.name, major: sector.major, theme: sector.theme,
        netAmount: sector.netAmount, turnover: sector.turnover,
        positive: sector.positive, count: sector.count,
        acceleration: sector.acceleration, flows: sector.flows,
      })),
    })),
    historyComplete: true,
    source: history.source,
    fetchedAt: history.fetchedAt,
    institutionalDate: history.institutionalDate,
    tpexDate: history.tpexDate,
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
