'use client';
import { useEffect, useState } from 'react';
import { full, percent, selectEtfRows, verified, type EtfData, type EtfSymbol, type Filter } from '@/lib/etf-view';
import { EtfResonance } from './etf-resonance';
import { getEtfFlow, peekEtfFlow } from '@/lib/etf-client-cache';
const symbols: EtfSymbol[] = ['0050', '0056', '00878', '00981A'];
const filters: { key: Filter; label: string }[] = [
  { key: 'all', label: '全部' }, { key: 'added', label: '加碼' },
  { key: 'reduced', label: '減碼' }, { key: 'new', label: '新進' }, { key: 'removed', label: '移除' },
];
export function EtfRanking({ onPick }: { onPick: (id: string) => void }) {
  const [panel, setPanel] = useState<'holdings' | 'resonance'>('holdings');
  const [symbol, setSymbol] = useState<EtfSymbol>('0050');
  const [filter, setFilter] = useState<Filter>('all');
  const [data, setData] = useState<EtfData | null>(() => peekEtfFlow('0050'));
  const [loading, setLoading] = useState(() => !peekEtfFlow('0050'));
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    const cached = !revision ? peekEtfFlow(symbol) : null;
    setData(cached); setLoading(!cached); setError('');
    void getEtfFlow(symbol, revision > 0)
      .then(json => { if (active) setData(json); })
      .catch(err => { if (active) setError(err.message || 'ETF 資料暫時無法取得'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [symbol, revision]);
  const ready = verified(data);
  const visible = ready ? selectEtfRows(data, filter) : [];
  return <section className="etf-view" aria-label="ETF 個股動向">
    <div className="etf-mode-tabs" role="group" aria-label="ETF 個股動向分類">
      <button type="button" aria-pressed={panel === 'holdings'} onClick={() => setPanel('holdings')}>ETF 持股</button>
      <button type="button" aria-pressed={panel === 'resonance'} onClick={() => setPanel('resonance')}>ETF 共振</button>
    </div>
    {panel === 'resonance' ? <EtfResonance onPick={onPick} /> : <>
    <div className="etf-picker" role="group" aria-label="選擇 ETF">
      {symbols.map(id => <button key={id} type="button" aria-pressed={symbol === id} onClick={() => { setSymbol(id); setFilter('all'); }}>{id}</button>)}
    </div>
    {loading && <p className="etf-notice" role="status">正在讀取官方完整持股…</p>}
    {!loading && error && <p className="etf-notice" role="alert">{error}。完整持股資料尚未驗證</p>}
    {!loading && data && <>
      <div className="etf-fund">
        <div><span className="etf-kicker">ETF 個股動向</span><h3>{data.fund.id} {data.fund.name}</h3>
          <span className="etf-type">{data.fund.type === 'active' ? '主動式' : '被動式'} · {data.fund.issuer}</span></div>
        <button type="button" className="etf-refresh" onClick={() => setRevision(value => value + 1)} disabled={loading}>↻ 更新</button>
      </div>
      <dl className="etf-facts">
        <div><dt>資料日期</dt><dd>{data.disclosureDate || '—'}</dd></div>
        <div><dt>持股檔數</dt><dd>{full(data.holdings, data.expectedCount, data.disclosureDate) ? data.expectedCount : '—'}</dd></div>
        <div><dt>持股權重合計</dt><dd>{full(data.holdings, data.expectedCount, data.disclosureDate) && Number.isFinite(data.weightTotal) ? percent(data.weightTotal) : '—'}</dd></div>
        <div><dt>前期日期</dt><dd>{ready ? data.previousDisclosureDate : '—'}</dd></div>
      </dl>
      <p className="etf-source">資料來源：<a href={data.fund.source} target="_blank" rel="noopener noreferrer">{data.fund.issuer}官方揭露</a></p>
      {!ready ? <p className="etf-notice" role="status">完整持股資料尚未驗證</p> : <>
        <div className="etf-section-head"><h4>完整持股與成分股變化</h4><span>目前 {data.expectedCount} 檔 · 前期 {data.previousExpectedCount} 檔</span></div>
        <div className="etf-filters" role="group" aria-label="成分股變化篩選">
          {filters.map(item => <button key={item.key} type="button" aria-pressed={filter === item.key} onClick={() => setFilter(item.key)}>{item.label}</button>)}
        </div>
        <div className="etf-rows" role="list" aria-label={`${symbol} ${filter === 'all' ? '完整持股' : filters.find(item => item.key === filter)?.label}`}>
          {visible.map(row => <div className="etf-holding" role="listitem" key={row.stockSymbol}>
            <div className="etf-holding-title"><strong>{row.stockName}</strong><span>{row.stockSymbol}</span></div>
            <div className="etf-holding-values"><span>目前 <b>{row.changeType === 'removed' ? '—' : percent(row.currentWeight)}</b></span><span>前期 <b>{row.changeType === 'new' ? '—' : percent(row.previousWeight)}</b></span></div>
            <strong className={`etf-delta ${row.changeType}`}>
              {row.changeType === 'new' ? 'NEW 新進' : row.changeType === 'removed' ? '移除' : row.changeType === 'unchanged' ? '— 0.00%' : `${row.changeType === 'added' ? '▲ +' : '▼ '}${percent(row.weightChange)}`}
            </strong>
          </div>)}
        </div>
        {!visible.length && <p className="etf-notice">本期沒有{filters.find(item => item.key === filter)?.label}成分股。</p>}
        <p className="etf-source">{data.method}</p>
      </>}
    </>}
    </>}
  </section>;
}
