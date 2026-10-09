import {reclassifyRows} from './classification-snapshot';
import {buildSectorSnapshots} from './sector-snapshot';
import { readSnapshot, writeSnapshot } from './server-snapshot';

const key = 'star-map:complete:v2';

export function completeStarMap(history: any) {
  const frames = history?.sectorFrames || [];
  const dates = [...new Set<string>(frames.map((frame: any) => frame.date))].sort();
  const latest = history?.replay?.at(-1);
  if (!history?.historyComplete || dates.length < 10 || !latest?.rows?.length ||
      dates.at(-1) !== latest.date) return null;
  return {
    date: latest.date,
    rows: latest.rows,
    replay: history.replay,
    sectorFrames: frames.map((frame: any) => ({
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
  };
}

export async function readStarMap() {
  const stored = await readSnapshot<any>(key);
  return stored?.data?.historyComplete && stored.data.sectorFrames?.length && stored.data.rows?.length
    ? (()=>{const replay=(stored.data.replay||[]).map((d:any)=>({...d,rows:reclassifyRows(d.rows||[])}));return {...stored,data:{...stored.data,rows:reclassifyRows(stored.data.rows),replay,sectorFrames:replay.length?buildSectorSnapshots(replay):stored.data.sectorFrames}};})() : null;
}

export async function writeStarMap(history: any) {
  const complete = completeStarMap(history);
  if (complete) await writeSnapshot(key, complete, complete.date);
  return complete;
}
