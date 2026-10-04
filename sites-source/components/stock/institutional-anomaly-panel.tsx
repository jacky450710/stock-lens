import "./institutional-anomaly.css";
import { primaryAnomalySignal } from "@/lib/institutional-anomaly";
const amount = (value: number | null) => value === null || !Number.isFinite(value) ? "—" : `${value >= 0 ? "+" : ""}${(value / 1000).toLocaleString("zh-TW", { maximumFractionDigits: 1 })} 張`;

export function InstitutionalAnomalyPanel({ anomaly }: { anomaly: any }) {
  if (!anomaly || anomaly.signalLevel === "unavailable") return null;
  const signal = primaryAnomalySignal(anomaly);
  if (!signal) return null;
  const entries = [["外資", anomaly.foreign], ["投信", anomaly.trust], ["自營商", anomaly.dealer]].filter(([, value]: any) => value?.score >= 75 && value.direction === signal.side);
  return <section className="institutional-anomaly-panel"><b>{signal.label}</b>{entries.map(([label, value]: any) => <details key={label} className={value.direction === "sell" ? "anomaly-sell" : "anomaly-buy"}><summary>{label}異常{value.direction === "sell" ? "賣超" : "買超"} · {amount(value.net)} · 分數 {Math.round(value.score)}</summary><div>20 日 Z-Score {value.zScore?.toFixed(2) ?? "—"}｜Participation {value.participationRate?.toFixed(2) ?? "—"}%｜近 5 日 {value.continuity5D.buyDays} 買／{value.continuity5D.sellDays} 賣｜5 日累計 {amount(value.continuity5D.cumulative)}｜Acceleration {amount(value.acceleration)}</div></details>)}</section>;
}
