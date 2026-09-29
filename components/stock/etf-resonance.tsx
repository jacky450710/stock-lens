'use client';
import { useEffect, useState } from 'react';
import { type EtfData } from '@/lib/etf-view';
import { type EtfCapitalResonance, type EtfResonanceHolding, type StockEtfResonance } from '@/lib/etf-resonance';
import { resonanceCards, resonanceFromCanonicalResponses, type ResonanceFilter } from '@/lib/etf-resonance-view';
import { getEtfFlow, peekEtfFlow } from '@/lib/etf-client-cache';

const symbols = ['0050', '0056', '00878', '00981A'];
const filters: { id: ResonanceFilter; name: string }[] = [
  { id: 'all', name: '全部' }, { id: 'added', name: '同步加碼' },
  { id: 'reduced', name: '同步減碼' }, { id: 'activePassive', name: '主動 × 被動' },
];
const pct = (weight: number) => `${weight.toFixed(2)}%`;
const delta = (weight: number) => `${weight > 0 ? '+' : ''}${weight.toFixed(2)}%`;

function HoldingLine({ holding }: { holding: EtfResonanceHolding }) {
  const { changeType } = holding;
  return <div className="etf-resonance-line">
    <span className="etf-resonance-etf">{holding.etfSymbol}<small>{holding.etfType === 'active' ? '主動' : '被動'}</small></span>
    <span className="etf-resonance-weights">
      <span>{changeType === 'new' ? '—' : pct(holding.previousWeight)}</span>
      <span aria-hidden="true">→</span>
      <b>{changeType === 'removed' ? '—' : pct(holding.currentWeight)}</b>
    </span>
    <strong className={`etf-resonance-change ${changeType}`}>
      {changeType === 'new' ? 'NEW 新進' : changeType === 'removed' ? '移除'
        : changeType === 'unchanged' ? '持平 0.00%'
        : `${changeType === 'added' ? '▲ ' : '▼ '}${delta(holding.weightChange)}`}
    </strong>
  </div>;
}
function ResonanceCard({ row, onPick }: { row: StockEtfResonance; onPick: (id: string) => void }) {
  const direction = row.resonanceDirection;
  const headline = direction === 'added' ? `🔥 ${row.resonanceEtfCount} 檔 ETF 同步加碼`
    : direction === 'reduced' ? `▼ ${row.resonanceEtfCount} 檔 ETF 同步減碼`
    : direction === 'mixed' ? '多空分歧' : '成分股異動';
  const aligned = row.activePassiveResonance.direction;
  return <button type="button" className="etf-resonance-card" onClick={() => onPick(row.stockSymbol)} aria-label={`${row.stockName} ${row.stockSymbol}，${headline}，查看個股分析`}>
    <span className="etf-resonance-title"><strong>{row.stockName}</strong><small>{row.stockSymbol}</small></span>
    <span className={`etf-resonance-headline ${direction}`}>{headline}</span>
    {aligned && <span className="etf-resonance-badge">主動＋被動同步{aligned === 'added' ? '加碼' : '減碼'}</span>}
    <span className="etf-resonance-lines">{row.etfs.map(holding => <HoldingLine key={holding.etfSymbol} holding={holding} />)}</span>
    <span className="etf-resonance-footer">
      <span>比較期間：{row.comparisonFrom} → {row.comparisonTo}<small>前期 {row.comparisonFrom} · 目前 {row.comparisonTo}</small></span>
      <span>ETF 權重變化合計：{row.aggregateWeightChange > 0 ? '+' : ''}{row.aggregateWeightChange.toFixed(2)} 個百分點</span>
    </span>
  </button>;
}

export function EtfResonance({ onPick }: { onPick: (id: string) => void }) {
  const cached = () => symbols.map(symbol => peekEtfFlow(symbol as EtfData['fund']['id']));
  const cachedResult = () => {
    const responses = cached();
    if (responses.some(response => !response)) return null;
    try { return resonanceFromCanonicalResponses(responses as EtfData[]); } catch { return null; }
  };
  const [filter, setFilter] = useState<ResonanceFilter>('all');
  const [result, setResult] = useState<EtfCapitalResonance | null>(cachedResult);
  const [loading, setLoading] = useState(() => !cachedResult());
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    void Promise.all(symbols.map(symbol => getEtfFlow(symbol as EtfData['fund']['id']))).then(responses => {
      if (active) setResult(resonanceFromCanonicalResponses(responses));
    }).catch(() => {
      if (active) setError(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);
  const cards = result ? resonanceCards(result, filter) : [];
  return <section className="etf-resonance" aria-label="ETF 共振">
    {loading ? <p className="etf-notice" role="status">正在核對四檔 ETF 的兩期完整持股…</p> :
      error || !result ? <p className="etf-notice" role="status">完整 ETF 持股資料尚未驗證</p> : <>
        <div className="etf-resonance-intro">
          <b>ETF 資金共振</b><span>比較期間：{result.comparisonFrom} → {result.comparisonTo}</span>
          <small>前期 {result.comparisonFrom} · 目前 {result.comparisonTo} · ETF 權重變化合計僅供比較，並非實際買賣金額。</small>
        </div>
        <div className="etf-resonance-filters" role="group" aria-label="ETF 共振篩選">
          {filters.map(item => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>{item.name}</button>)}
        </div>
        <div className="etf-resonance-list" role="list" aria-label={filters.find(item => item.id === filter)?.name}>
          {cards.map(row => <div role="listitem" key={row.stockSymbol}><ResonanceCard row={row} onPick={onPick} /></div>)}
        </div>
        {!cards.length && <p className="etf-notice">這個比較期間沒有符合條件的 ETF 共振。</p>}
      </>}
  </section>;
}
