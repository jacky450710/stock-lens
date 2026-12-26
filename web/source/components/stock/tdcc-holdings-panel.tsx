'use client';

import {useState} from 'react';
import {
  TDCC_DEFAULTS, TDCC_THRESHOLDS, tdccValue, tdccWeekPrices,
  type TdccMetric, type TdccSelection, type TdccWeek,
} from '@/lib/tdcc-holdings';
import './fundamentals-panel.css';
import './tdcc-holdings.css';

const integer = new Intl.NumberFormat('zh-TW');
const percent = (n: number | null) => n === null ? '—' : n.toFixed(2) + '%';

function Series({values, x, y, tone, dots = false}: {
  values: (number | null)[]; x: (i: number) => number; y: (n: number) => number;
  tone: string; dots?: boolean;
}) {
  let path = '';
  const points: {cx: number; cy: number; index: number}[] = [];
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (value === null) continue;
    const cx = x(i), cy = y(value);
    const previous = i > 0 && values[i - 1] !== null;
    const next = i + 1 < values.length && values[i + 1] !== null;
    path += (previous ? ' L' : ' M') + cx + ',' + cy;
    if (dots || !previous && !next) points.push({cx, cy, index: i});
  }
  return <g className={tone}>
    <path d={path} fill="none" stroke="currentColor" strokeWidth="1.8" vectorEffect="non-scaling-stroke"/>
    {points.map(({cx, cy, index}) => <circle key={index} cx={cx} cy={cy} r="2.7" fill="currentColor"/>)}
  </g>;
}

function scale(values: (number | null)[], top: number, bottom: number) {
  const actual = values.filter((n): n is number => n !== null);
  const low = Math.min(...actual), high = Math.max(...actual);
  const padding = Math.max((high - low) * .08, .01);
  return (value: number) => bottom - (value - low + padding) / (high - low + 2 * padding) * (bottom - top);
}

function periodLabel(date: string) {
  return date.slice(2).replaceAll('-', '/');
}

function TdccTrend({history, selection, metric, prices}: {
  history: TdccWeek[]; selection: TdccSelection; metric: TdccMetric; prices: (number | null)[];
}) {
  const inst = history.map(row => tdccValue(row, 'gt', selection.gt, metric));
  const retail = history.map(row => tdccValue(row, 'lte', selection.lte, metric));
  const plotLeft = 11, plotRight = 349;
  const start = Date.parse(history[0].date), end = Date.parse(history.at(-1)!.date);
  const x = (i: number) => end === start ? (plotLeft + plotRight) / 2 :
    plotLeft + (Date.parse(history[i].date) - start) / (end - start) * (plotRight - plotLeft);
  const y = scale([...inst, ...retail], 8, 120);
  const label = (value: number | null) => value === null ? '—' :
    metric === 'ratio' ? percent(value) : integer.format(value) + ' 人';
  const latestPrice = prices.at(-1) ?? null;
  const hasPrices = prices.some(value => value !== null);
  return <>
    <div className="tdcc-legend">
      <span className="tdcc-up">● 大戶 {label(inst.at(-1) ?? null)}</span>
      <span className="tdcc-down">● 散戶 {label(retail.at(-1) ?? null)}</span>
      <span>● 股價{latestPrice !== null ? ' ' + latestPrice.toFixed(2) : ''}（{hasPrices ? '獨立刻度' : '同期收盤暫缺'}）</span>
    </div>
    <svg className="tdcc-chart" viewBox="0 0 360 145" role="img"
      aria-label={`大戶與散戶${metric === 'ratio' ? '持股比例' : '持股人數'}，及股價週走勢`}>
      {[12, 64, 118].map(n => <line key={n} x1={plotLeft} x2={plotRight} y1={n} y2={n} stroke="var(--border)"/>)}
      {hasPrices && <Series values={prices} x={x} y={scale(prices, 8, 120)} tone="tdcc-price" dots={history.length < 10}/>}
      <Series values={inst} x={x} y={y} tone="tdcc-up" dots={history.length < 10}/>
      <Series values={retail} x={x} y={y} tone="tdcc-down" dots={history.length < 10}/>
      {history.length === 1
        ? <text x={x(0)} y="140" textAnchor="middle">{periodLabel(history[0].date)}</text>
        : <><text x={plotLeft} y="140">{periodLabel(history[0].date)}</text>
          <text x={plotRight} y="140" textAnchor="end">{periodLabel(history.at(-1)!.date)}</text></>}
    </svg>
  </>;
}

export function TdccHoldingsPanel({history, loading, bars, selection, onSelect}: {
  history: TdccWeek[] | null; loading: boolean;
  bars: Parameters<typeof tdccWeekPrices>[1]; selection: TdccSelection; onSelect: (selection: TdccSelection) => void;
}) {
  const [metric, setMetric] = useState<TdccMetric>('ratio');
  return <section className="fund-card fund-financial stock-tdcc" aria-label="大戶與散戶持股">
    <div className="fund-heading"><h2>大戶與散戶持股</h2>{!!history?.length && <span>集保週資料 · {history.at(-1)!.date}</span>}</div>
    {(['gt', 'lte'] as const).map(group => {
      const label = group === 'gt' ? '大戶持股 >' : '散戶持股 ≤';
      return <div key={group} className="tdcc-choice" role="group" aria-label={label + ' 張'}>
        <span>{label}</span><div>{TDCC_THRESHOLDS[group].map(lots =>
          <button type="button" key={lots} aria-pressed={selection[group] === lots} aria-label={lots + ' 張'}
            onClick={() => onSelect({...selection, [group]: lots})}>{lots}</button>)}</div><span>張</span>
      </div>;
    })}
    <div className="tdcc-metric tdcc-choice" role="group" aria-label="集保資料檢視">
      <button type="button" aria-pressed={metric === 'ratio'} onClick={() => setMetric('ratio')}>張數比例</button>
      <button type="button" aria-pressed={metric === 'holders'} onClick={() => setMetric('holders')}>持股人數</button>
    </div>
    {history?.length ? <>
      <TdccTrend history={history} selection={selection} metric={metric} prices={tdccWeekPrices(history, bars)}/>
      <p className="tdcc-note">{history.length < 26 && '每週累積中 · '}{history.length} 期 · 比例增減以百分點計</p>
      <div className="tdcc-table" tabIndex={0} role="region" aria-label="集保週明細">
        <table>
          <thead><tr><th scope="col">日期</th><th scope="col">大戶持股 (%)</th><th scope="col">大戶增減 (%)</th>
            <th scope="col">散戶持股 (%)</th><th scope="col">總股東人數</th></tr></thead>
          <tbody>{history.map((row, i) => {
            const holding = tdccValue(row, 'gt', selection.gt, 'ratio');
            const prior = i > 0 ? tdccValue(history[i - 1], 'gt', selection.gt, 'ratio') : null;
            const change = holding === null || prior === null ? null : Math.round((holding - prior) * 100) / 100;
            return <tr key={row.date}><th scope="row">{periodLabel(row.date)}</th>
              <td className="tdcc-up">{percent(holding)}</td>
              <td className={change === null || change === 0 ? '' : change > 0 ? 'tdcc-up' : 'tdcc-down'}>
                {change !== null && change > 0 ? '+' : ''}{percent(change)}</td>
              <td className="tdcc-down">{percent(tdccValue(row, 'lte', selection.lte, 'ratio'))}</td>
              <td>{integer.format(row.totalHolders)}</td></tr>;
          }).reverse()}</tbody>
        </table>
      </div>
    </> : <TdccNotice loading={loading}/>}
  </section>;
}

export function TdccNotice({loading}: {loading: boolean}) {
  return <p className="tdcc-note tdcc-notice" role="status">{loading ? '正在讀取集保週資料…' : '集保週資料累積中'}</p>;
}

export function TdccCandlePlot({rows, selection = TDCC_DEFAULTS, onSelect, width, left, right, x, selected}: {
  rows: (TdccWeek | null)[]; selection?: TdccSelection; onSelect: (next: TdccSelection) => void;
  width: number; left: number; right: number;
  x: (i: number) => number; selected: number;
}) {
  const holding = rows.map(row => row ? tdccValue(row, 'gt', selection.gt, 'ratio') : null);
  const retail = rows.map(row => row ? tdccValue(row, 'lte', selection.lte, 'ratio') : null);
  const y = scale([...holding, ...retail], 8, 74);
  const active = rows[selected];
  return <div className="tdcc-candle">
    <div className="tdcc-choice tdcc-candle-choices" role="group" aria-label="大戶持股門檻"
      onPointerDown={e => e.stopPropagation()} onPointerMove={e => e.stopPropagation()}
      onDoubleClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
      {TDCC_THRESHOLDS.gt.map(lots => <button type="button" key={lots}
        aria-pressed={selection.gt === lots} onClick={() => onSelect({...selection, gt: lots})}>
        {lots}張
      </button>)}
    </div>
    <div className="tdcc-legend"><span className="tdcc-up">● 大戶 &gt;{selection.gt} 張 {percent(holding[selected] ?? null)}</span>
      <span className="tdcc-down">● 散戶 ≤{selection.lte} 張 {percent(retail[selected] ?? null)}</span>
      {active && <span>集保 {periodLabel(active.date)}</span>}</div>
    {rows.some(Boolean) ? <svg className="tdcc-chart" viewBox={`0 0 ${width} 82`} role="img" aria-label="集保持股比例與 K 線日期對齊">
      {[10, 41, 72].map(n => <line key={n} x1={left} x2={right} y1={n} y2={n} stroke="var(--border)"/>)}
      <Series values={holding} x={x} y={y} tone="tdcc-up"/>
      <Series values={retail} x={x} y={y} tone="tdcc-down"/>
      <line x1={x(selected)} x2={x(selected)} y1="5" y2="78" stroke="var(--muted-foreground)" strokeDasharray="3 4"/>
    </svg> : <p className="tdcc-note">目前 K 線區間沒有可對齊的集保週資料</p>}
  </div>;
}
