import {chartTimeLabel} from '@/lib/intraday-candles';
import './kd-indicator.css';

type Point = {k: number; d: number};
type Props = {points: readonly (Point | null | undefined)[]; dates: readonly string[]; modeLabel: string; maxPoints?: number; provisional?: boolean};
const scale = [100, 80, 50, 20, 0] as const;
const valid = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;
const valueLabel = (v: number) => v.toFixed(2);
const coord = (i: number, length: number) => length <= 1 ? 100 : 100 * i / (length - 1);

function trace(points: Props['points'], key: keyof Point) {
 let previous = false;
 return points.map((point, i) => {
  const value = point?.[key];
  if (!valid(value)) { previous = false; return ''; }
  const command = previous ? 'L' : 'M';
  previous = true;
  return `${command} ${coord(i, points.length)} ${100 - value}`;
 }).join(' ');
}

export function KDIndicator({points, dates, modeLabel, provisional, maxPoints=60}: Props) {
 const window = points.slice(-maxPoints);
 const recentDates = dates.slice(-window.length);
 const latest = window.at(-1), previous = window.at(-2);
 const hasLatest = !!latest && valid(latest.k) && valid(latest.d);
 const hasPrevious = !!previous && valid(previous.k) && valid(previous.d);
 const zone = !hasLatest ? null : latest.k >= 80 ? '高檔區' : latest.k <= 20 ? '低檔區' : '中間區';
 const relation = !hasLatest ? null : latest.k > latest.d
  ? (hasPrevious && previous.k <= previous.d ? 'K 向上穿越 D' : 'K 高於 D')
  : latest.k < latest.d
   ? (hasPrevious && previous.k >= previous.d ? 'K 向下穿越 D' : 'K 低於 D')
   : 'K 與 D 相同';
 const firstDate = recentDates[0], latestDate = recentDates.at(-1);
 const kTrace = trace(window, 'k'), dTrace = trace(window, 'd');

 return <div className="stock-kd">
  <div className="stock-kd-summary">
   <div className="stock-kd-values" aria-label="最新 K 與 D 數值">
    <span className="stock-kd-k"><i aria-hidden="true"/>K <b>{hasLatest ? valueLabel(latest.k) : '—'}</b></span>
    <span className="stock-kd-d"><i aria-hidden="true"/>D <b>{hasLatest ? valueLabel(latest.d) : '—'}</b></span>
   </div>
   <span className="stock-kd-window">{modeLabel}{provisional ? ' · 盤中暫估' : ''}{window.length ? ` · 近 ${window.length} 根` : ''}</span>
  </div>
  {kTrace || dTrace ? <figure className="stock-kd-figure">
   <div className="stock-kd-chart" role="img" aria-label="KD 走勢，固定 0 至 100，20 和 80 為參考線">
    <div className="stock-kd-plot">
     <div className="stock-kd-band stock-kd-high" />
     <div className="stock-kd-band stock-kd-low" />
     {scale.map(tick => <span key={tick} className="stock-kd-grid" data-reference={tick === 20 || tick === 80} style={{top:`${100 - tick}%`}} />)}
     <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path className="stock-kd-d" d={dTrace} />
      <path className="stock-kd-k" d={kTrace} />
     </svg>
     {hasLatest && <>
      <i className="stock-kd-dot stock-kd-d" style={{top:`${100 - latest.d}%`}} />
      <i className="stock-kd-dot stock-kd-k" style={{top:`${100 - latest.k}%`}} />
     </>}
    </div>
    <div className="stock-kd-axis" aria-hidden="true">{scale.map(tick => <span key={tick} style={{top:`${100 - tick}%`}}>{tick}</span>)}</div>
   </div>
   <figcaption className="stock-kd-dates">
    <span>{firstDate && firstDate !== latestDate ? chartTimeLabel(firstDate) : ''}</span>
    <span>{latestDate ? chartTimeLabel(latestDate) : ''}</span>
   </figcaption>
  </figure> : <p className="stock-kd-empty">目前無可用的 KD 資料。</p>}
  {hasLatest && <p className="stock-kd-state"><strong>{zone}</strong><span>{relation}</span></p>}
 </div>;
}
