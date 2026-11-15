export type InstitutionalAmounts = {
  foreign: number;
  trust: number;
  dealer: number;
};
export type ResonanceKind =
  "collaboration" | "abandon" | "foreign" | "trust" | "dealer" | "none";
export type Resonance = {
  kind: ResonanceKind;
  level: 0 | 1 | 2 | 3;
  label: string;
  icon: string;
  syncDays: number;
  abandonDays: number;
  intensity: number;
};

const labels: Record<ResonanceKind, [string, string]> = {
  collaboration: ["土洋合作", "🟡"],
  abandon: ["三大棄守", "🔴"],
  foreign: ["外資主導", "🔵"],
  trust: ["投信主導", "🟠"],
  dealer: ["自營主導", "🟣"],
  none: ["", ""],
};
const blank: Resonance = {
  kind: "none",
  level: 0,
  label: "",
  icon: "",
  syncDays: 0,
  abandonDays: 0,
  intensity: 0,
};

/**
 * Amounts and turnover are both in 億元. Thresholds are deliberately normalized
 * by turnover, so a large sector is not automatically treated as resonance.
 */
export function assessInstitutionalResonance(
  amounts: InstitutionalAmounts,
  turnover: number,
  recent: InstitutionalAmounts[] = [],
): Resonance {
  if (!Number.isFinite(turnover) || turnover <= 0) return blank;
  const rate = (v: number) => (v / turnover) * 100;
  const foreignRate = rate(amounts.foreign),
    trustRate = rate(amounts.trust),
    dealerRate = rate(amounts.dealer);
  const syncDays = recent
    .slice(-5)
    .filter((d) => d.foreign > 0 && d.trust > 0).length;
  const abandonDays = recent
    .slice(-5)
    .filter((d) => d.foreign < 0 && d.trust < 0 && d.dealer < 0).length;
  const cooperation = foreignRate + trustRate;
  let level: 0 | 1 | 2 | 3 = 0;
  if (
    amounts.foreign > 0 &&
    amounts.trust > 0 &&
    foreignRate >= 0.025 &&
    trustRate >= 0.025
  ) {
    if (cooperation >= 0.35 && syncDays >= 3) level = 3;
    else if (cooperation >= 0.18 && syncDays >= 2) level = 2;
    else if (cooperation >= 0.08 && syncDays >= 1) level = 1;
  }
  if (level) {
    const [label, icon] = labels.collaboration;
    return {
      kind: "collaboration",
      level,
      label,
      icon,
      syncDays,
      abandonDays,
      intensity: cooperation,
    };
  }
  const sellIntensity = Math.abs(
    Math.min(0, foreignRate) + Math.min(0, trustRate) + Math.min(0, dealerRate),
  );
  if (
    amounts.foreign < 0 &&
    amounts.trust < 0 &&
    amounts.dealer < 0 &&
    sellIntensity >= 0.18 &&
    abandonDays >= 1
  ) {
    const [label, icon] = labels.abandon;
    return {
      kind: "abandon",
      level: 0,
      label,
      icon,
      syncDays,
      abandonDays,
      intensity: sellIntensity,
    };
  }
  const positive = [
    ["foreign", foreignRate],
    ["trust", trustRate],
    ["dealer", dealerRate],
  ] as const;
  const totalPositive = positive.reduce(
    (sum, [, value]) => sum + Math.max(0, value),
    0,
  );
  const dominant = [...positive].sort((a, b) => b[1] - a[1])[0];
  if (
    dominant[1] >= 0.12 &&
    totalPositive > 0 &&
    dominant[1] / totalPositive >= 0.68
  ) {
    const kind = dominant[0] as ResonanceKind,
      [label, icon] = labels[kind];
    return {
      kind,
      level: 0,
      label,
      icon,
      syncDays,
      abandonDays,
      intensity: dominant[1],
    };
  }
  return { ...blank, syncDays, abandonDays };
}

export const resonanceClass = (r: Resonance) =>
  r.kind === "collaboration"
    ? `resonance-collaboration resonance-level-${r.level}`
    : r.kind === "none"
      ? ""
      : `resonance-${r.kind}`;
