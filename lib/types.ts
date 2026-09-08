export type Market = 'TWSE' | 'TPEx';

export type InstitutionalFlow = {
  date: string;
  foreignNet: number | null;
  trustNet: number | null;
  dealerSelfNet: number | null;
  dealerHedgeNet: number | null;
  dealerNet: number | null;
  institutionalTotal: number | null;
  source: 'TWSE' | 'TPEx' | 'fallback';
  fetchedAt: string;
  status: 'ok' | 'stale' | 'unavailable';
};

export type MovingAverageDeduction = {
  period: 5 | 10 | 20 | 60;
  currentMa: number | null;
  todayDeduction: number | null;
  nextDeduction: number | null;
  direction: 'up' | 'down' | 'flat' | 'unknown';
};

export type TechnicalPattern = {
  name: string;
  confidence: number;
  support?: number | null;
  resistance?: number | null;
  breakout?: number | null;
  invalidation?: number | null;
  note: string;
};

export type StockSnapshot = {
  symbol: string;
  name: string;
  market: Market;
  price: number | null;
  changePercent: number | null;
  dataDate: string | null;
  institutional: InstitutionalFlow | null;
  deductions: MovingAverageDeduction[];
  pattern: TechnicalPattern | null;
};
