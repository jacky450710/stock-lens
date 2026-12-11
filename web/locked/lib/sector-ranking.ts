import { fundSectorDefinition } from './fund-sector-registry';
import type { PublishedSectorDay, TodayQuote, TodaySnapshot } from './today-dashboard-model';

type SectorRankingMember = Pick<TodayQuote, 'market' | 'symbol' | 'name' | 'close' | 'pct' | 'turnover'>;
type SectorRankingRow = {
  name: string;
  category: string;
  industry: string;
  change: number | null;
  changeCount: number;
  netAmount: number | null;
  turnover: number | null;
  turnoverCount: number;
  focus: SectorRankingMember | null;
  members: SectorRankingMember[];
};
export type SectorRankingSort = 'change' | 'netAmount' | 'turnover' | 'focus';

/** Keep the published trading day's amounts before analytics replaces the sector series. */
export function sectorRankingPublication(snapshot: TodaySnapshot): PublishedSectorDay[] {
  const date = snapshot.quoteDate || snapshot.date;
  return snapshot.sectors.map(({ name, members, daily, netAmount }) => {
    const day = daily.find(item => item.date === date);
    return { name, members, netAmount: day ? day.amount : daily.length ? null : netAmount };
  });
}

export function buildSectorRanking(date: string, sectors: PublishedSectorDay[], quotes: TodayQuote[]): SectorRankingRow[] {
  const quotesByStock = new Map(quotes.map(quote => [`${quote.market}:${quote.symbol}`, quote]));

  return sectors.map(sector => {
    const separator = sector.name.search(/[｜|]/);
    const category = separator < 0 ? fundSectorDefinition(sector.name)?.major ?? '' : sector.name.slice(0, separator).trim();
    const industry = separator < 0 ? sector.name : sector.name.slice(separator + 1).trim() || sector.name;
    const members = sector.members.map(member => {
      const quote = quotesByStock.get(`${member.market}:${member.symbol}`);
      const current = quote?.date === date ? quote : undefined;
      return { ...member, name: quote?.name ?? member.symbol, close: current?.close ?? null, pct: current?.pct ?? null, turnover: current?.turnover ?? null };
    });

    let changeSum = 0;
    let changeCount = 0;
    let turnoverSum = 0;
    let turnoverCount = 0;
    let focus: SectorRankingMember | null = null;
    for (const member of members) {
      if (member.pct !== null) {
        changeSum += member.pct;
        changeCount++;
      }
      if (member.turnover !== null) {
        turnoverSum += member.turnover;
        turnoverCount++;
        if (focus === null || member.turnover > (focus.turnover ?? 0)) focus = member;
      }
    }

    return {
      name: sector.name,
      category,
      industry,
      change: changeCount ? changeSum / changeCount : null,
      changeCount,
      netAmount: sector.netAmount,
      turnover: turnoverCount ? turnoverSum : null,
      turnoverCount,
      focus,
      members,
    };
  });
}

export function sortSectorRanking(rows: SectorRankingRow[], key: SectorRankingSort, direction: 'ascending' | 'descending') {
  const value = (row: SectorRankingRow) => key === 'focus' ? row.focus?.pct ?? null : row[key];
  return [...rows].sort((left, right) => {
    const a = value(left);
    const b = value(right);
    if (a === null && b !== null) return 1;
    if (b === null && a !== null) return -1;
    const difference = a !== null && b !== null ? a - b : 0;
    return (direction === 'ascending' ? difference : -difference) || left.name.localeCompare(right.name, 'zh-TW');
  });
}
