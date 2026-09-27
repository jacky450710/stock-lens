const symbols = ['2308', '2330', '2454', '2303', '2345'] as const;

type DailyRow = {
  id: string;
  tradeDate: string;
  foreign: number;
  trust: number;
  dealer: number;
  total: number;
};

/** A bounded projection of the existing snapshot, without its market-wide payload. */
export function phase10aDiagnostic(snapshot: {
  dataDate: string | null;
  data: { tradeDate: string; dailyRows: DailyRow[]; records: unknown[] };
}) {
  const { data, dataDate } = snapshot;
  if (!dataDate || data.tradeDate !== dataDate || !Array.isArray(data.dailyRows) || !Array.isArray(data.records)) {
    throw new Error('PHASE10A_INVALID_SNAPSHOT');
  }
  const bySymbol = new Map<string, DailyRow>();
  for (const row of data.dailyRows) {
    if (typeof row.id === 'string' && !bySymbol.has(row.id)) bySymbol.set(row.id, row);
  }
  return {
    dataDate,
    dailyRowsLength: data.dailyRows.length,
    uniqueSymbols: bySymbol.size,
    recordsLength: data.records.length,
    lookups: symbols.map(symbol => {
      const row = bySymbol.get(symbol);
      return row ? {
        symbol, found: true,
        foreignNet: row.foreign, trustNet: row.trust,
        dealerNet: row.dealer, totalNet: row.total,
        institutionalDataDate: row.tradeDate,
      } : {
        symbol, found: false,
        foreignNet: null, trustNet: null, dealerNet: null, totalNet: null,
        institutionalDataDate: null,
      };
    }),
  };
}
