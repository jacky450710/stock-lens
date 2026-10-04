export type LatestTradingDay<T> = { date: string; data: T; checkedAt: string };

// Weekdays are candidates, not evidence of trading. Official reports confirm
// holidays, unscheduled closures and post-close publication readiness.
export function taipeiTradingCandidates(days = 35, now = Date.now()) {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(now);
  const base = new Date(`${today}T00:00:00Z`);
  return Array.from({ length: days }, (_, offset) => {
    const d = new Date(base);
    d.setUTCDate(d.getUTCDate() - offset);
    return d;
  }).filter(d => ![0, 6].includes(d.getUTCDay()))
    .map(d => d.toISOString().slice(0, 10))
    .filter(date => date !== today || time >= '13:30');
}
export const compactDate = (date: string) => date.replaceAll('-', '');
export async function latestValidTradingDay<T>(
  fetchDay: (compact: string) => Promise<T>,
  valid: (data: T, requested: string) => boolean,
  days = 35,
): Promise<LatestTradingDay<T>> {
  let last: unknown;
  const deadline = Date.now() + 45_000;
  for (const date of taipeiTradingCandidates(days)) {
    if (Date.now() > deadline) break;
    try {
      const data = await fetchDay(compactDate(date));
      if (valid(data, date)) return { date, data, checkedAt: new Date().toISOString() };
    } catch (error) { last = error; }
  }
  throw last || Error('官方來源尚未提供最近有效交易日資料');
}
export function marketSnapshotFresh(data: any, now = Date.now()) {
  const checked = Date.parse(data?.checkedAt || '');
  return data?.dateValidation === 'official-complete-v1' && Number.isFinite(checked)
    && now >= checked && now - checked < 300_000;
}
export function completeMarketDay(data: any, date: string) {
  const { twDaily, t86, tpexDaily, tpexInstitutional } = data;
  const unique = (rows: any[]) => new Set(rows.map(row => row.symbol || row.id)).size === rows.length;
  const validQuotes = (rows: any[]) => rows.filter(row => row.close > 0 && row.volume !== null && row.turnoverValue !== null && row.change !== null).length > 100;
  return twDaily.payload?.stat === 'OK' && String(twDaily.payload.date) === compactDate(date)
    && String(t86?.date) === compactDate(date) && t86?.stat === 'OK'
    && [twDaily.rows, data.twInstitutional, tpexDaily, tpexInstitutional].every(rows =>
      Array.isArray(rows) && rows.length > 100 && rows.every((row: any) =>
        (row.tradeDate || row.date) === date) && unique(rows))
    && validQuotes(twDaily.rows) && validQuotes(tpexDaily);
}

// Validate each included exchange independently. Missing exchanges are explicitly
// unavailable, never populated with undated or another session's data.
export function marketDayCoverage(data: any, date: string) {
  const check = (prices: any[], institutions: any[]) =>
    Array.isArray(prices) && Array.isArray(institutions) && prices.length > 100 && institutions.length > 100
    && prices.every(r => r.tradeDate === date) && institutions.every(r => r.date === date)
    && new Set(prices.map(r => r.symbol)).size === prices.length
    && new Set(institutions.map(r => r.id)).size === institutions.length
    && prices.filter(r => r.close > 0 && r.volume !== null && r.turnoverValue !== null && r.change !== null).length > 100;
  return {
    twse: data.twDaily?.payload?.stat === 'OK' && String(data.twDaily.payload.date) === compactDate(date)
      && data.t86?.stat === 'OK' && String(data.t86.date) === compactDate(date)
      && check(data.twDaily.rows, data.twInstitutional),
    tpex: check(data.tpexDaily, data.tpexInstitutional),
  };
}
