import { FUND_SECTORS, fundSectorDefinition } from './fund-sector-registry';
import { stockIdentity } from './stock-universe';
import type { MarketName, PublishedSectorDay, TodayQuote, TodaySnapshot, TodayStock } from './today-dashboard-model';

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

function sectorLabels(name: string) {
  const separator = name.search(/[｜|]/);
  const sector = separator < 0 ? name.trim() : name.slice(separator + 1).trim() || name;
  return { category: separator < 0 ? fundSectorDefinition(sector)?.major ?? '' : name.slice(0, separator).trim(), industry: sector };
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Keep the published trading day's amounts before analytics replaces the sector series. */
export function sectorRankingPublication(snapshot: TodaySnapshot): PublishedSectorDay[] {
  const date = snapshot.quoteDate || snapshot.date;
  return (Array.isArray(snapshot.sectors) ? snapshot.sectors : []).filter(sector => typeof sector?.name === 'string').map(({ name, members, daily, netAmount }) => {
    const amount = Array.isArray(daily) && daily.length ? daily.find(item => item?.date === date)?.amount : netAmount;
    return { name, members: Array.isArray(members) ? members : [], netAmount: finite(amount) ? amount : null };
  });
}

export function buildSectorRanking(date: string, sectors: PublishedSectorDay[], quotes: TodayQuote[], stocks: TodayStock[] = []): SectorRankingRow[] {
  const validQuotes = quotes.filter(quote => quote?.symbol);
  const quotesByStock = new Map(validQuotes.map(quote => [`${quote.market}:${quote.symbol}`, quote]));
  const names = new Set(sectors.filter(sector => typeof sector?.name === 'string').map(sector => sectorLabels(sector.name).industry));
  const ranking = sectors.filter(sector => typeof sector?.name === 'string');

  // The NAS publication can contain only a subset of the configured fine industries.
  if (ranking.length < 64) {
    const markets = new Map<string, MarketName>();
    const flows = new Map<string, number>();
    for (const stock of stocks) {
      if (!stock?.symbol) continue;
      markets.set(stock.symbol, stock.market);
      const day = Array.isArray(stock.days) ? stock.days.find(row => row?.date === date) : undefined;
      if (finite(day?.total)) flows.set(`${stock.market}:${stock.symbol}`, day.total);
    }
    for (const quote of validQuotes) markets.set(quote.symbol, quote.market);

    for (const definition of FUND_SECTORS) {
      if (names.has(definition.name)) continue;
      const members = definition.ids.flatMap(symbol => {
        const listing = stockIdentity(symbol)?.market;
        const market = markets.get(symbol) ?? (listing === '上市' ? 'TWSE' : listing === '上櫃' ? 'TPEx' : null);
        return market ? [{ market, symbol }] : [];
      });
      let netAmount: number | null = null;
      for (const member of members) {
        const key = `${member.market}:${member.symbol}`;
        const quote = quotesByStock.get(key);
        const shares = flows.get(key);
        if (quote?.date === date && finite(quote.close) && finite(shares)) netAmount = (netAmount ?? 0) + shares * quote.close;
      }
      ranking.push({ name: `${definition.major}｜${definition.name}`, members, netAmount });
    }
  }

  return ranking.map(sector => {
    const { category, industry } = sectorLabels(sector.name);
    const roster = Array.isArray(sector.members) ? sector.members.filter(member => member?.symbol) : [];
    const members = roster.map(member => {
      const quote = quotesByStock.get(`${member.market}:${member.symbol}`);
      const current = quote?.date === date ? quote : undefined;
      return { ...member, name: quote?.name ?? member.symbol, close: finite(current?.close) ? current.close : null, pct: finite(current?.pct) ? current.pct : null, turnover: finite(current?.turnover) ? current.turnover : null };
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
      netAmount: finite(sector.netAmount) ? sector.netAmount : null,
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
