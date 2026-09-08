'use client';

import { useCallback, useEffect, useState } from 'react';

type Flow = {
  date: string;
  foreignNet: number | null;
  trustNet: number | null;
  dealerNet: number | null;
  institutionalTotal: number | null;
  source: string;
  fetchedAt: string;
  status: string;
};

const fmt = (v: number | null | undefined) => v == null ? '—' : `${Math.round(v).toLocaleString('zh-TW')} 張`;

export default function Home() {
  const [symbol, setSymbol] = useState('8996');
  const [market, setMarket] = useState<'TWSE' | 'TPEx'>('TWSE');
  const [flow, setFlow] = useState<Flow | null>(null);
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string>('—');
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setMessage('');
    try {
      const res = await fetch(`/api/institutional?symbol=${encodeURIComponent(symbol)}&market=${market}&t=${Date.now()}`, { cache: 'no-store' });
      const json = await res.json();
      setFlow(json.data ?? null);
      setMessage(json.message ?? '');
      setUpdatedAt(new Date().toLocaleString('zh-TW', { hour12: false }));
    } catch {
      setFlow(null);
      setMessage('資料更新失敗，請稍後重新整理');
    } finally {
      setLoading(false);
    }
  }, [symbol, market]);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    let startY = 0;
    const onStart = (e: TouchEvent) => { if (window.scrollY === 0) startY = e.touches[0].clientY; };
    const onEnd = (e: TouchEvent) => {
      const endY = e.changedTouches[0].clientY;
      if (window.scrollY === 0 && endY - startY > 80) void refresh();
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchend', onEnd, { passive: true });
    return () => { window.removeEventListener('touchstart', onStart); window.removeEventListener('touchend', onEnd); };
  }, [refresh]);

  return (
    <main className="shell">
      <header className="hero">
        <div>
          <div className="eyebrow">台灣市場 / 個股研究工作台</div>
          <h1>股析 STOCK LENS <span>By Jacky</span></h1>
          <p>看見數字背後的趨勢。</p>
        </div>
        <button className="refresh" onClick={() => void refresh()} disabled={loading}>{loading ? '更新中…' : '重新整理'}</button>
      </header>

      <section className="searchCard">
        <input value={symbol} onChange={(e) => setSymbol(e.target.value.trim())} placeholder="輸入台股股號" />
        <select value={market} onChange={(e) => setMarket(e.target.value as 'TWSE' | 'TPEx')}>
          <option value="TWSE">上市 TWSE</option>
          <option value="TPEx">上櫃 TPEx</option>
        </select>
        <button onClick={() => void refresh()}>分析股票</button>
      </section>

      <section className="focusCard">
        <div className="sectionTitle"><div><small>MARKET FLOW</small><h2>今日資金焦點</h2></div><span>最後更新 {updatedAt}</span></div>
        <div className="focusGrid">
          <div><small>資料狀態</small><strong>{flow?.status === 'ok' ? '最新' : flow?.status === 'stale' ? '最近交易日' : '等待資料'}</strong></div>
          <div><small>資料來源</small><strong>{flow?.source ?? '—'}</strong></div>
          <div><small>資料日期</small><strong>{flow?.date || '—'}</strong></div>
        </div>
        <p className="hint">手機在頁面頂端往下拉，可強制重新抓取資料，不沿用舊快取。</p>
      </section>

      <section className="panel">
        <div className="sectionTitle"><div><small>CHIPS</small><h2>{symbol} 法人籌碼</h2></div></div>
        <div className="chipGrid">
          <article><small>外資</small><strong>{fmt(flow?.foreignNet)}</strong></article>
          <article><small>投信</small><strong>{fmt(flow?.trustNet)}</strong></article>
          <article><small>自營商</small><strong>{fmt(flow?.dealerNet)}</strong></article>
          <article><small>三大法人合計</small><strong>{fmt(flow?.institutionalTotal)}</strong></article>
        </div>
        {message && <p className="warning">{message}</p>}
      </section>

      <section className="panel twoCol">
        <article>
          <small>MA DEDUCTION</small><h2>均線扣抵值</h2>
          <p>MA5 / MA10 / MA20 / MA60 將顯示今日扣抵、下一扣抵與均線自然彎曲方向。</p>
          <div className="placeholder">下一階段接入歷史日 K 後即時計算</div>
        </article>
        <article>
          <small>PATTERN ENGINE</small><h2>動態技術線型</h2>
          <p>不再固定 M 頭 / W 底，改辨識箱型、趨勢、通道、旗型、三角收斂、缺口與重要波段結構。</p>
          <div className="placeholder">以有效支撐壓力取代微小 K 棒摩擦區</div>
        </article>
      </section>

      <nav className="bottomNav">
        <button>個股</button><button>今日焦點</button><button className="active">籌碼排行榜</button><button>族群瀑布圖</button>
      </nav>
    </main>
  );
}
