'use client';

import {useEffect,useState} from 'react';
import {readApiJson} from '@/lib/client-api-error';
import type {GooayeMentions} from '@/lib/gooaye-mentions';
import './gooaye-badge.css';

const stanceClass = {'看多':'bullish','看空':'bearish','中立':'neutral'} as const;

export function GooayeBadge({symbol}:{symbol:string}) {
  const [data,setData] = useState<GooayeMentions|null>(null);

  useEffect(() => {
    if (!/^[0-9]{4}$/.test(symbol)) return;
    const controller = new AbortController();
    const query = new URLSearchParams({screen:'gooaye',gooayeSymbol:symbol});
    void fetch('/api/today-dashboard?' + query,{signal:controller.signal,cache:'no-store'})
      .then(readApiJson).then(value => {
        if (!controller.signal.aborted && value.symbol === symbol && Array.isArray(value.mentions) && value.latestEpisode) {
          setData(value);
        }
      }).catch(() => {});
    return () => controller.abort();
  }, [symbol]);

  if (data?.symbol !== symbol || !data.latestEpisode || !data.mentions.length) return null;
  const {mentions,latestEpisode} = data;
  const latest = mentions[0];

  return <details className="gooaye-badge">
    <summary>
      <span className={`gooaye-stance ${stanceClass[latest.stance]}`}>
        股癌 {latest.episode} {latest.stance} · <time dateTime={latest.date}>{latest.date.slice(5).replace('-','/')}</time>
      </span>
      <span className="gooaye-count">共提及 {mentions.length} 次</span>
    </summary>
    <div className="panel gooaye-history">
      <ul className="stock-story-list">
        {mentions.map(row => <li key={`${row.episode}-${row.date}`}>
          <div className="stock-story-meta">
            <strong>{row.episode}</strong>
            <time dateTime={row.date}>{row.date}</time>
            <span className={`gooaye-stance ${stanceClass[row.stance]}`}>{row.stance}</span>
          </div>
          <p>{row.reason}</p>
          {row.quote && <blockquote>「{row.quote}」</blockquote>}
        </li>)}
      </ul>
      <p className="gooaye-notice">立場為 AI 依節目內容判斷，僅供參考，非投資建議；內容整理自《股癌 Gooaye》節目，最新一集 {latestEpisode.episode}（{latestEpisode.date}）。</p>
    </div>
  </details>;
}
