export const INSTITUTIONAL_ANOMALY_CONFIG = {
  lookback: 20,
  thresholds: { normal: 59, attention: 74, notable: 84, strong: 85 },
  weights: { zScore: 0.35, participation: 0.25, continuity: 0.2, acceleration: 0.1, liquidity: 0.1 },
} as const;

export type InvestorKey = "foreign" | "trust" | "dealer";
export type InstitutionalDay = {
  date: string;
  foreign: number | null;
  trust: number | null;
  dealer: number | null;
  volume: number | null;
  turnoverValue?: number | null;
};
export type InvestorAnomaly = {
  net: number | null;
  zScore: number | null;
  participationRate: number | null;
  continuity5D: { buyDays: number; sellDays: number; cumulative: number | null };
  acceleration: number | null;
  liquidityConfirmation: number | null;
  score: number | null;
  direction: "buy" | "sell" | "neutral" | "unavailable";
};
export type InstitutionalAnomaly = {
  foreign: InvestorAnomaly;
  trust: InvestorAnomaly;
  dealer: InvestorAnomaly;
  institutionalAnomalyScore: number | null;
  coBuyScore: number | null;
  coSellScore: number | null;
  signalType: "coBuy" | "coSell" | "foreign" | "trust" | "dealer" | "none";
  signalLevel: "normal" | "attention" | "notable" | "strong" | "unavailable";
};

/** Direction-preserving candidates derived from one canonical daily record. */
export function anomalyCandidates(anomaly: InstitutionalAnomaly, side: "buy" | "sell", investor?: InvestorKey) {
  return (["foreign", "trust", "dealer"] as const)
    .filter((key) => !investor || key === investor)
    .map((key) => ({ key, value: anomaly[key] }))
    .filter(({ value }) => value.direction === side && value.net !== null && (side === "buy" ? value.net > 0 && (value.zScore ?? -Infinity) >= 0 : value.net < 0 && (value.zScore ?? Infinity) <= 0) && value.score !== null);
}

/** Single shared display signal for heatmap and individual-stock cards. */
export function primaryAnomalySignal(anomaly: InstitutionalAnomaly | null | undefined) {
  if (!anomaly) return null;
  if (anomaly.coBuyScore !== null && anomaly.coBuyScore >= 75) return { type: "coBuy", side: "buy" as const, score: anomaly.coBuyScore, label: anomaly.coBuyScore >= 85 ? "🟡🔥 強烈土洋同買" : "🟡 土洋同步異常買超" };
  if (anomaly.coSellScore !== null && anomaly.coSellScore >= 75) return { type: "coSell", side: "sell" as const, score: anomaly.coSellScore, label: anomaly.coSellScore >= 85 ? "🔴⚠ 強烈土洋同賣" : "🔴 土洋同步異常賣超" };
  const best = (["buy", "sell"] as const).flatMap((side) => anomalyCandidates(anomaly, side)).filter(({ value }) => (value.score ?? 0) >= 75).sort((a, b) => (b.value.score ?? 0) - (a.value.score ?? 0))[0];
  if (!best) return null;
  const names: Record<InvestorKey, string> = { foreign: "外資", trust: "投信", dealer: "自營商" };
  return { type: best.key, side: best.value.direction as "buy" | "sell", score: best.value.score!, label: `${best.value.direction === "buy" ? "🔥" : "⚠"} ${names[best.key]}異常${best.value.direction === "buy" ? "買超" : "賣超"}` };
}

const clamp = (value: number) => Math.max(0, Math.min(100, value));
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const standardDeviation = (values: number[]) => {
  if (values.length < 2) return null;
  const average = mean(values), variance = values.reduce((sum, value) => sum + (value - average) ** 2, 0) / values.length;
  return Math.sqrt(variance);
};
const direction = (value: number | null): InvestorAnomaly["direction"] => value === null ? "unavailable" : value > 0 ? "buy" : value < 0 ? "sell" : "neutral";
const level = (score: number | null): InstitutionalAnomaly["signalLevel"] => score === null ? "unavailable" : score >= 85 ? "strong" : score >= 75 ? "notable" : score >= 60 ? "attention" : "normal";

export function investorAnomaly(days: InstitutionalDay[], key: InvestorKey): InvestorAnomaly {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const latest = sorted.at(-1), net = latest?.[key] ?? null;
  if (net === null || !latest || !Number.isFinite(latest.volume) || latest.volume! <= 0)
    return { net, zScore: null, participationRate: null, continuity5D: { buyDays: 0, sellDays: 0, cumulative: null }, acceleration: null, liquidityConfirmation: null, score: null, direction: "unavailable" };
  const history = sorted.slice(Math.max(0, sorted.length - 1 - INSTITUTIONAL_ANOMALY_CONFIG.lookback), -1).map((day) => day[key]).filter((value): value is number => value !== null);
  const deviation = standardDeviation(history), average = history.length ? mean(history) : null;
  const zScore = average !== null && deviation !== null ? deviation > 0 ? (net - average) / deviation : net === average ? 0 : Math.sign(net - average) * 3 : null;
  const recent5 = sorted.slice(-5).map((day) => day[key]).filter((value): value is number => value !== null);
  const prior5 = sorted.slice(-10, -5).map((day) => day[key]).filter((value): value is number => value !== null);
  const cumulative = recent5.length === 5 ? recent5.reduce((sum, value) => sum + value, 0) : null;
  const acceleration = cumulative !== null && prior5.length === 5 ? cumulative - prior5.reduce((sum, value) => sum + value, 0) : null;
  const participationRate = Math.abs(net) / latest.volume! * 100;
  const zComponent = zScore === null ? null : clamp(Math.abs(zScore) / 3 * 100);
  const participationComponent = clamp(participationRate / 5 * 100);
  const continuityComponent = clamp((Math.max(recent5.filter((value) => value > 0).length, recent5.filter((value) => value < 0).length) / 5) * 100);
  const accelerationComponent = acceleration === null ? null : clamp(Math.abs(acceleration) / Math.max(1, Math.abs(cumulative || 0), Math.abs(net) * 5) * 100);
  const volumes = sorted.slice(-21, -1).map((day) => day.volume).filter((value): value is number => value !== null && value > 0);
  const liquidityConfirmation = volumes.length ? clamp((latest.volume! / mean(volumes)) / 2 * 100) : null;
  const components = [
    [zComponent, INSTITUTIONAL_ANOMALY_CONFIG.weights.zScore],
    [participationComponent, INSTITUTIONAL_ANOMALY_CONFIG.weights.participation],
    [continuityComponent, INSTITUTIONAL_ANOMALY_CONFIG.weights.continuity],
    [accelerationComponent, INSTITUTIONAL_ANOMALY_CONFIG.weights.acceleration],
    [liquidityConfirmation, INSTITUTIONAL_ANOMALY_CONFIG.weights.liquidity],
  ] as const;
  const availableWeight = components.reduce((sum, [value, weight]) => sum + (value === null ? 0 : weight), 0);
  const score = availableWeight ? clamp(components.reduce((sum, [value, weight]) => sum + (value === null ? 0 : value * weight), 0) / availableWeight) : null;
  return { net, zScore, participationRate, continuity5D: { buyDays: recent5.filter((value) => value > 0).length, sellDays: recent5.filter((value) => value < 0).length, cumulative }, acceleration, liquidityConfirmation, score, direction: direction(net) };
}

export function institutionalAnomaly(days: InstitutionalDay[]): InstitutionalAnomaly {
  const foreign = investorAnomaly(days, "foreign"), trust = investorAnomaly(days, "trust"), dealer = investorAnomaly(days, "dealer");
  const scores = [foreign.score, trust.score, dealer.score].filter((score): score is number => score !== null);
  const institutionalAnomalyScore = scores.length ? Math.max(...scores) : null;
  const agreement = foreign.direction === trust.direction && (foreign.direction === "buy" || foreign.direction === "sell");
  const shared = agreement && foreign.score !== null && trust.score !== null ? clamp((foreign.score + trust.score) / 2) : null;
  const participation = foreign.participationRate !== null && trust.participationRate !== null ? clamp((foreign.participationRate + trust.participationRate) / 10 * 100) : null;
  const resonanceScore = (side: "buy" | "sell") => {
    if (!agreement || foreign.direction !== side || shared === null || participation === null)
      return null;
    const continuity = foreign.continuity5D[side === "buy" ? "buyDays" : "sellDays"] + trust.continuity5D[side === "buy" ? "buyDays" : "sellDays"];
    // Individual anomaly scores already include their Z-score, participation,
    // acceleration and liquidity confirmation. This layer adds explicit
    // same-direction agreement and 5-day continuity for the pair.
    return clamp(shared * .65 + participation * .2 + clamp(continuity / 10 * 100) * .15);
  };
  const coBuyScore = resonanceScore("buy");
  const coSellScore = resonanceScore("sell");
  const dominant = ([['foreign', foreign], ['trust', trust], ['dealer', dealer]] as const).filter(([, value]) => value.score !== null).sort((a, b) => b[1].score! - a[1].score!)[0];
  const signalType = coBuyScore !== null && coBuyScore >= 75 ? "coBuy" : coSellScore !== null && coSellScore >= 75 ? "coSell" : dominant?.[1].score && dominant[1].score >= 75 ? dominant[0] : "none";
  const topScore = signalType === "coBuy" ? coBuyScore : signalType === "coSell" ? coSellScore : dominant?.[1].score ?? institutionalAnomalyScore;
  return { foreign, trust, dealer, institutionalAnomalyScore, coBuyScore, coSellScore, signalType, signalLevel: level(topScore) };
}

/**
 * Derive market-wide rows from the same 20-session institutional history used
 * by the replay. Records with an incomplete history are deliberately omitted;
 * callers must render an unavailable state instead of treating them as zero.
 */
export function anomalyRowsFromReplay(
  replay: Array<{ date: string; rows: Array<any> }>,
  latestRows: Array<any>,
) {
  const latest = new Map(latestRows.map((row) => [String(row.id), row]));
  const bySymbol = new Map<string, InstitutionalDay[]>();
  for (const frame of replay) {
    for (const row of frame.rows || []) {
      const current = latest.get(String(row.id));
      if (!current || !Number.isFinite(Number(current.volume)) || Number(current.volume) <= 0)
        continue;
      const day: InstitutionalDay = {
        date: frame.date,
        foreign: Number(row.foreign),
        trust: Number(row.trust),
        dealer: Number(row.dealer),
        volume: Number(current.volume),
      };
      if (![day.foreign, day.trust, day.dealer, day.volume].every(Number.isFinite))
        continue;
      bySymbol.set(String(row.id), [...(bySymbol.get(String(row.id)) || []), day]);
    }
  }
  return [...bySymbol].flatMap(([id, days]) => {
    const row = latest.get(id);
    if (!row || days.length < INSTITUTIONAL_ANOMALY_CONFIG.lookback) return [];
    const anomaly = institutionalAnomaly(days.slice(-INSTITUTIONAL_ANOMALY_CONFIG.lookback));
    if (!anomaly.institutionalAnomalyScore) return [];
    return [{
      id,
      name: row.name,
      market: row.market,
      quoteDate: row.tradeDate || null,
      institutionalDate: replay.at(-1)?.date || null,
      changePct: row.changePct ?? null,
      foreign: row.foreign,
      trust: row.trust,
      dealer: row.dealer,
      total: row.total,
      volume: row.volume,
      turnover: row.turnover,
      historyDays: days.length,
      anomaly,
    }];
  });
}
