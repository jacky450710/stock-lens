'use client';

import {useEffect,useState} from 'react';
import {loadGooayeMentions,type GooayeMentions} from '@/lib/gooaye-mentions';
import './gooaye-badge.css';

const stanceClass = {'看多':'bullish','看空':'bearish','中立':'neutral'} as const;

export function GooayeBadge({symbol}:{symbol:string}) {
  const [data,setData] = useState<GooayeMentions|null>(null);

  useEffect(() => {
    let active = true;
    void loadGooayeMentions(symbol).then(value => {
      if (active) setData(value);
    }).catch(() => {});
    return () => { active = false; };
  }, [symbol]);

  return data?.symbol === symbol ? <GooayeHistory data={data}/> : null;
}

export function GooayeHistory({data}:{data:GooayeMentions}) {
  if (!data.latestEpisode || !data.mentions.length) return null;
  const {mentions,latestEpisode} = data;
  const latest = mentions[0];

  return <details className="gooaye-badge">
    <summary>
      <span className={`gooaye-stance ${stanceClass[latest.stance]}`}>
        股癌 {latest.episode} {latest.stance} · <time dateTime={latest.date}>{latest.date.slice(5).replace('-','/')}</time>
      </span>
      {mentions.length > 1 && <span className="gooaye-count">共提及 {mentions.length} 次</span>}
    </summary>
    <div className="panel gooaye-history">
      <ul className="stock-story-list">
        {mentions.map((row,index) => <li key={`${row.episode}-${row.date}-${index}`}>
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
