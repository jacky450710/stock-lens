export const ANOMALY_VERSION = 'institutional-v2-2026-09-14';
export const INSTITUTIONAL_ANOMALY_CONFIG = {
  lookback: 20,
  zThreshold: 1.5,
  liquidity: { shares: 500000, turnover: 20000000 },
  thresholds: { normal: 59, attention: 74, notable: 84, strong: 85 },
  weights: { zScore: 0.35, participation: 0.25, continuity: 0.2, acceleration: 0.1, liquidity: 0.1 },
} as const;

export type InvestorKey = "foreign" | "trust" | "dealer" | "total";
export type InstitutionalDay = {
  date: string;
  foreign: number | null;
  trust: number | null;
  dealer: number | null;
  volume: number | null;
  turnoverValue?: number | null;
  total?: number | null;
};
export type InvestorAnomaly = {
  status?: string;
  tradeDate?: string | null;
  historicalMean?: number | null;
  historicalStd?: number | null;
  historyCount?: number;
  population?: string;
  lookback?: number;
  currentValue?: number|null;
  zScoreFormula?: string;
  components?: Record<string, number | null>;
  sameDirectionDays?: number | null;
  accelerationState?: string;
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
  version?: string;
  total?: InvestorAnomaly;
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
  return (["foreign", "trust", "dealer", ...(investor === 'total' ? ['total' as const] : [])] as const)
    .filter((key) => !investor || key === investor)
    .map((key) => ({ key, value: anomaly[key] }))
    .filter((item): item is {key: InvestorKey;value: InvestorAnomaly} => Boolean(item.value))
    .filter(({ value }) => value.direction === side && value.net !== null && (side === "buy" ? value.net > 0 && (value.zScore ?? -Infinity) >= INSTITUTIONAL_ANOMALY_CONFIG.zThreshold : value.net < 0 && (value.zScore ?? Infinity) <= -INSTITUTIONAL_ANOMALY_CONFIG.zThreshold) && value.score !== null);
}

/** Single shared display signal for heatmap and individual-stock cards. */
export function primaryAnomalySignal(anomaly: InstitutionalAnomaly | null | undefined) {
  if (!anomaly) return null;
  if (anomaly.coBuyScore !== null && anomaly.coBuyScore >= 75) return { type: "coBuy", side: "buy" as const, score: anomaly.coBuyScore, label: anomaly.coBuyScore >= 85 ? "🟡🔥 強烈土洋同買" : "🟡 土洋同步異常買超" };
  if (anomaly.coSellScore !== null && anomaly.coSellScore >= 75) return { type: "coSell", side: "sell" as const, score: anomaly.coSellScore, label: anomaly.coSellScore >= 85 ? "🔴⚠ 強烈土洋同賣" : "🔴 土洋同步異常賣超" };
  const best = (["buy", "sell"] as const).flatMap((side) => anomalyCandidates(anomaly, side)).filter(({ value }) => (value.score ?? 0) >= 75).sort((a, b) => (b.value.score ?? 0) - (a.value.score ?? 0))[0];
  if (!best) return null;
  const names: Record<InvestorKey, string> = { foreign: "外資", trust: "投信", dealer: "自營商", total: "三大法人" };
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
export const anomalyLevel = (score: number | null): InstitutionalAnomaly["signalLevel"] => score === null ? "unavailable" : score >= INSTITUTIONAL_ANOMALY_CONFIG.thresholds.strong ? "strong" : score > INSTITUTIONAL_ANOMALY_CONFIG.thresholds.attention ? "notable" : score > INSTITUTIONAL_ANOMALY_CONFIG.thresholds.normal ? "attention" : "normal";
const level = anomalyLevel;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** All inputs use shares and TWD. Conflicting duplicate dates fail closed. */
export function canonicalInstitutionalDays(days: InstitutionalDay[]) {
  const byDate = new Map<string, InstitutionalDay>();
  for (const d of days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) continue;
    const next: InstitutionalDay = { date:d.date,foreign:finite(d.foreign)?d.foreign:null,trust:finite(d.trust)?d.trust:null,dealer:finite(d.dealer)?d.dealer:null,volume:finite(d.volume)&&d.volume>=0?d.volume:null,turnoverValue:finite(d.turnoverValue)&&d.turnoverValue>=0?d.turnoverValue:null };
    const old=byDate.get(d.date);
    if(old) for(const k of ['foreign','trust','dealer','volume','turnoverValue'] as const) if(old[k]!==next[k]) next[k]=null;
    next.total=[next.foreign,next.trust,next.dealer].every(finite)?next.foreign!+next.trust!+next.dealer!:null;
    byDate.set(d.date,next);
  }
  return [...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

export function investorAnomaly(days: InstitutionalDay[], key: InvestorKey): InvestorAnomaly {
  const sorted = canonicalInstitutionalDays(days);
  const latest = sorted.at(-1), net = latest?.[key] ?? null;
  if (net === null || !latest || !Number.isFinite(latest.volume) || latest.volume! <= 0)
    return { status:'MISSING_DATA',tradeDate:latest?.date??null,net, zScore: null, participationRate: null, continuity5D: { buyDays: 0, sellDays: 0, cumulative: null }, acceleration: null, liquidityConfirmation: null, score: null, direction: direction(net) };
  const history = sorted.slice(0,-1).map(day=>day[key]).filter(finite).slice(-INSTITUTIONAL_ANOMALY_CONFIG.lookback);
  const deviation = standardDeviation(history), average = history.length ? mean(history) : null;
  const zScore = history.length===20 && average !== null && deviation !== null && deviation>0 ? (net-average)/deviation : null;
  const recent5 = sorted.slice(-5).map((day) => day[key]).filter(finite);
  const prior5 = sorted.slice(-10, -5).map((day) => day[key]).filter(finite);
  const cumulative = recent5.length === 5 ? recent5.reduce((sum, value) => sum + value, 0) : null;
  const acceleration = cumulative !== null && prior5.length === 5 ? cumulative - prior5.reduce((sum, value) => sum + value, 0) : null;
  const participationRate = Math.abs(net) / latest.volume! * 100;
  const zComponent = zScore === null ? null : clamp(Math.abs(zScore) / 3 * 100);
  const participationComponent = clamp(participationRate / 5 * 100);
  const sameDirectionDays=recent5.length===5?recent5.filter(v=>Math.sign(v)===Math.sign(net)&&net!==0).length:null;
  const continuityComponent = sameDirectionDays===null?null:sameDirectionDays/5*100;
  const accelerationComponent = acceleration === null ? null : clamp(Math.max(0,acceleration*Math.sign(net)) / Math.max(1, Math.abs(cumulative || 0), Math.abs(net) * 5) * 100);
  const volumes = sorted.slice(-21, -1).map((day) => day.volume).filter((value): value is number => value !== null && value > 0);
  const turnovers=sorted.slice(-21,-1).map(d=>d.turnoverValue).filter((v):v is number=>finite(v)&&v>=0);
  const limits=INSTITUTIONAL_ANOMALY_CONFIG.liquidity;
  const liquidityConfirmation = volumes.length===20 && turnovers.length===20 && finite(latest.turnoverValue) ? clamp(Math.min(1,latest.volume!/limits.shares,latest.turnoverValue/limits.turnover,mean(volumes)/limits.shares,mean(turnovers)/limits.turnover)*100) : null;
  const components = [
    [zComponent, INSTITUTIONAL_ANOMALY_CONFIG.weights.zScore],
    [participationComponent, INSTITUTIONAL_ANOMALY_CONFIG.weights.participation],
    [continuityComponent, INSTITUTIONAL_ANOMALY_CONFIG.weights.continuity],
    [accelerationComponent, INSTITUTIONAL_ANOMALY_CONFIG.weights.acceleration],
    [liquidityConfirmation, INSTITUTIONAL_ANOMALY_CONFIG.weights.liquidity],
  ] as const;
  const status=history.length<20?'INSUFFICIENT_HISTORY':deviation===0?'ZERO_VARIANCE':components.some(([v])=>v===null)?'MISSING_DATA':'VALID';
  // A liquidity multiplier prevents thin trading from receiving an extreme score.
  const score = status==='VALID' ? clamp(components.reduce((sum,[v,w])=>sum+v!*w,0)*liquidityConfirmation!/100) : null;
  const prior=cumulative!==null&&acceleration!==null?cumulative-acceleration:null;
  const accelerationState=prior===null||cumulative===null?'UNAVAILABLE':prior*cumulative<0?'REVERSAL':cumulative>0?(acceleration!>0?'ACCELERATING_BUY':'DECELERATING_BUY'):cumulative<0?(acceleration!<0?'ACCELERATING_SELL':'DECELERATING_SELL'):'NEUTRAL';
  return {status,population:'same symbol and investor, previous 20 finite observations excluding current',lookback:20,currentValue:net,zScoreFormula:'(current - mean) / populationStandardDeviation',tradeDate:latest.date,historicalMean:average,historicalStd:deviation,historyCount:history.length,sameDirectionDays,accelerationState,components:{zScore:zComponent,participation:participationComponent,continuity:continuityComponent,acceleration:accelerationComponent,liquidity:liquidityConfirmation},net, zScore, participationRate, continuity5D: { buyDays: recent5.filter((value) => value > 0).length, sellDays: recent5.filter((value) => value < 0).length, cumulative }, acceleration, liquidityConfirmation, score, direction: direction(net) };
}

export function institutionalAnomaly(days: InstitutionalDay[]): InstitutionalAnomaly {
  const foreign = investorAnomaly(days, "foreign"), trust = investorAnomaly(days, "trust"), dealer = investorAnomaly(days, "dealer");
  const total=investorAnomaly(days,'total');
  const institutionalAnomalyScore = total.score;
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
  return { version:ANOMALY_VERSION,total,foreign, trust, dealer, institutionalAnomalyScore, coBuyScore, coSellScore, signalType, signalLevel: level(topScore) };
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
      if (!current)
        continue;
      const number=(v:unknown)=>finite(v)?v:null;
      const day: InstitutionalDay = {
        date: frame.date,
        foreign: number(row.foreign),
        trust: number(row.trust),
        dealer: number(row.dealer),
        volume: row.priceDataDate===frame.date?number(row.volume):null,
        turnoverValue:row.priceDataDate===frame.date?number(row.turnover):null,
      };
      if (![day.foreign, day.trust, day.dealer].every(finite))
        continue;
      bySymbol.set(String(row.id), [...(bySymbol.get(String(row.id)) || []), day]);
    }
  }
  return [...bySymbol].flatMap(([id, days]) => {
    const row = latest.get(id);
    if (!row || days.length < INSTITUTIONAL_ANOMALY_CONFIG.lookback+1) return [];
    const ordered=canonicalInstitutionalDays(days),latestDay=ordered.at(-1)!;
    const anomaly = institutionalAnomaly(ordered);
    if (anomaly.institutionalAnomalyScore===null) return [];
    return [{
      id,
      name: row.name,
      market: row.market,
      quoteDate: row.tradeDate || null,
      institutionalDate: latestDay.date,
      changePct: row.changePct ?? null,
      foreign: latestDay.foreign,
      trust: latestDay.trust,
      dealer: latestDay.dealer,
      total: latestDay.total,
      volume: latestDay.volume,
      turnover: latestDay.turnoverValue,
      historyDays: days.length,
      anomaly,
    }];
  });
}
