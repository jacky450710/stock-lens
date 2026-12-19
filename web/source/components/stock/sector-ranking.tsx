"use client";

import { ChevronDown } from 'lucide-react';
import { Fragment, useId, useMemo, useState } from 'react';
import { buildSectorRanking, sortSectorRanking, type SectorRankingSort } from '@/lib/sector-ranking';
import { chineseStockName } from '@/lib/stock-display';
import type { TodaySnapshot, TodayStock } from '@/lib/today-dashboard-model';

const columns: { key: SectorRankingSort; label: string }[] = [
  { key: 'change', label: '漲跌幅' },
  { key: 'netAmount', label: '資金流向' },
  { key: 'turnover', label: '成交金額' },
  { key: 'focus', label: '焦點股漲跌幅' },
];
const number = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const previewRows = 10;

function signColor(value: number | null) {
  if (value === null || value === 0) return undefined;
  return value > 0 ? 'industry-ranking-up' : 'industry-ranking-down';
}

function percent(value: number | null) {
  return value === null ? '—' : `${signed.format(value)}%`;
}

export function SectorRanking({ snapshot, stocks, loading, onPick }: {
  snapshot: TodaySnapshot | null;
  stocks: TodayStock[];
  loading: boolean;
  onPick: (symbol: string) => void;
}) {
  const date = snapshot?.quoteDate || snapshot?.date || '';
  const sectors = snapshot?.sectorRanking;
  const quotes = snapshot?.quotes;
  const rows = useMemo(() => date && Array.isArray(quotes) ? buildSectorRanking(date, Array.isArray(sectors) ? sectors : [], quotes, stocks) : [], [date, sectors, quotes, stocks]);
  const [sort, setSort] = useState<{ key: SectorRankingSort; direction: 'ascending' | 'descending' }>({ key: 'netAmount', direction: 'descending' });
  const ranked = useMemo(() => sortSectorRanking(rows, sort.key, sort.direction), [rows, sort]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const detailId = useId();
  const tableId = useId();
  const toggle = (name: string) => setExpanded(open => open === name ? null : name);

  if (ranked.length === 0) return <p className="industry-ranking-meta" role="status">{loading ? '讀取產業排行中…' : '目前尚無產業排行資料。'}</p>;

  return (
    <div className="industry-ranking">
      <p className="industry-ranking-meta"><time dateTime={date}>{date}</time> · 金額以億元計<span className="industry-ranking-scroll-hint">左右滑動看完整欄位</span></p>
      <div className="industry-ranking-scroll" tabIndex={0} role="region" aria-label="當日產業排行">
        <table id={tableId} className="industry-ranking-table" aria-label={`${date} 產業排行`}>
          <thead>
            <tr>
              <th className="industry-ranking-name" scope="col">細分產業</th>
              {columns.map(({ key, label }) => (
                <th key={key} scope="col" aria-sort={sort.key === key ? sort.direction : undefined}>
                  <button type="button" onClick={() => setSort(current => ({ key, direction: current.key === key && current.direction === 'descending' ? 'ascending' : 'descending' }))}>
                    {label}<span className="industry-ranking-arrows" aria-hidden="true"><span>▲</span><span>▼</span></span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(showAll ? ranked : ranked.slice(0, previewRows)).map(row => {
              const open = expanded === row.name;
              const { focus } = row;
              return (
                <Fragment key={row.name}>
                  <tr className="industry-ranking-row" data-expanded={open} onClick={() => toggle(row.name)}>
                    <th className="industry-ranking-name" scope="row">
                      <button type="button" aria-expanded={open} aria-controls={open ? detailId : undefined}>
                        <span>
                          {row.category && <small>{row.category}</small>}
                          <strong>{row.industry}</strong>
                        </span>
                        <ChevronDown size={13} aria-hidden="true" />
                      </button>
                    </th>
                    <td className={signColor(row.change)} title={`有漲跌幅的成分股 ${row.changeCount}／${row.members.length} 檔`}>{percent(row.change)}</td>
                    <td className={signColor(row.netAmount)}>{row.netAmount === null ? '—' : signed.format(row.netAmount / 1e8)}</td>
                    <td title={`有成交金額的成分股 ${row.turnoverCount}／${row.members.length} 檔`}>
                      {row.turnover === null ? '—' : `${row.turnoverCount < row.members.length ? '≈' : ''}${number.format(row.turnover / 1e8)}`}
                    </td>
                    <td>
                      {focus ? (
                        <button type="button" className="industry-ranking-focus" onClick={event => {
                          event.stopPropagation();
                          onPick(focus.symbol);
                        }}>
                          <span>{chineseStockName(focus.symbol, focus.name)}</span><b className={signColor(focus.pct)}>{percent(focus.pct)}</b>
                        </button>
                      ) : '—'}
                    </td>
                  </tr>
                  {open && (
                    <tr>
                      <td colSpan={5} className="industry-ranking-detail-cell">
                        <div id={detailId} className="industry-ranking-detail">
                          <div className="industry-ranking-member-grid industry-ranking-member-head">
                            <strong>成分股 · {row.members.length} 檔</strong><span>收盤</span><span>漲跌幅</span><span>成交（億）</span>
                          </div>
                          {row.members.map(member => (
                            <button className="industry-ranking-member-grid" type="button" key={`${member.market}:${member.symbol}`} onClick={() => onPick(member.symbol)}>
                              <span><strong>{chineseStockName(member.symbol, member.name)}</strong><small>{member.symbol} {member.market === 'TWSE' ? '上市' : '上櫃'}</small></span>
                              <span>{member.close === null ? '—' : number.format(member.close)}</span>
                              <span className={signColor(member.pct)}>{percent(member.pct)}</span>
                              <span>{member.turnover === null ? '—' : number.format(member.turnover / 1e8)}</span>
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {ranked.length > previewRows && <button type="button" className="industry-ranking-more" aria-expanded={showAll} aria-controls={tableId} onClick={() => {
        if (showAll) setExpanded(null);
        setShowAll(!showAll);
      }}>
        {showAll ? '收合' : `展開全部（共 ${ranked.length} 項）`}<ChevronDown size={14} aria-hidden="true" />
      </button>}
    </div>
  );
}
