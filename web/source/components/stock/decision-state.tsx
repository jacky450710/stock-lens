'use client';
import {formatInstitutionalLotValue,formatInstitutionalShares} from '@/lib/institutional-units';

import {useMemo} from 'react';
import {decisionEngine} from '@/lib/decision-engine';
import type {decisionOverview} from '@/lib/decision-scoring';
const factorNames:Record<string,string>={trend:'趨勢',momentum:'動能',institutional:'法人籌碼',etf:'ETF 方向',fundamentals:'基本面',risk:'風險調整'};
export function DecisionState({data,overview,compact=false}:{data:any;overview:ReturnType<typeof decisionOverview>;compact?:boolean}){
 const result=useMemo(()=>decisionEngine(data,overview),[data,overview]),flow=result.capitalFlowNarrative,energy=result.bullBearEnergy;
 const reasons=[...new Set(flow.headlines.flatMap(n=>n.reasons))].slice(0,3);
 const hasHigh=result.visibleRisks.some(r=>r.level==='高');
 return <div className="decision-state-blocks" aria-label="資金與風險觀察">
  <section className="decision-state-section"><h3>主力語意</h3><p className="decision-capital-summary">{flow.summary}</p><ul>{reasons.map(r=><li key={r}>{r}</li>)}</ul><p className="decision-date">{flow.institutionalDate&&`法人資料日 ${flow.institutionalDate}`}{flow.etfDate&&` · ETF 持股資料日 ${flow.etfDate}`}</p></section>
  <section className="decision-state-section"><h3>多空能量</h3><div className="decision-energy-score"><strong>{energy.score??'—'}<small> / 100</small></strong><b>{energy.state}</b></div><p>短中期市場狀態，與綜合評分不同。有效資料完整度 {energy.dataCompleteness}%</p>{!compact&&<div className="decision-energy-factors">{(['bullishFactors','bearishFactors'] as const).map(key=><div key={key}><h4>{key==='bullishFactors'?'多方因子':'空方因子'}</h4>{energy[key].length?<ul>{energy[key].slice(0,3).map(f=><li key={f.key}><b>{factorNames[f.key]}</b>：{f.reason}</li>)}</ul>:<p>目前無明顯{key==='bullishFactors'?'多方':'空方'}因子</p>}</div>)}</div>}</section>
  {!compact&&<section className="decision-state-section"><h3>風險雷達</h3>{result.visibleRisks.length? <><div className="decision-risk-list">{result.visibleRisks.map(r=><div key={r.key} className={'decision-risk risk-'+r.level}><div><b>{r.label}</b><span>{r.level}</span></div><p>{r.reason}</p></div>)}</div>{result.riskRadar.some(r=>r.score===null)&&<p>部分風險可判定，缺漏項目待補</p>}{!hasHigh&&<p>目前已取得資料中無明顯高風險訊號</p>}</>:<p>有效資料待補，暫不判定風險</p>}</section>}
  {!compact&&<details className="decision-details"><summary>查看資金、能量與風險依據</summary><p>缺漏資料不填 0；未通過驗證的資料不參與。部分或最近有效資料會降低完整度。ETF 僅代表持股方向。</p>{energy.completeness.map(c=><p key={c.key}>{({rawPrice:'行情',institutional:'法人',etf:'ETF',revenue:'營收',valuation:'估值'} as Record<string,string>)[c.key]}：{c.status==='complete'?'完整':c.status==='partial'?'部分／最近有效資料':'尚無資料'}{c.dataDate&&` · ${c.dataDate}`}</p>)}{flow.narratives.map((n,i)=><div key={n.label+i}><h4>{n.label} · {n.direction==='bullish'?'偏多':n.direction==='bearish'?'偏空':'中性'}</h4><p>訊號強度 {n.strength===null?'待補':n.strength+' / 100'}</p></div>)}{energy.factors.map(f=><div key={f.key}><h4>{factorNames[f.key]} · {f.score} / 100 · 權重 {Math.round(f.normalizedWeight*100)}%</h4><p>{f.reason}</p>{f.evidence.slice(0,3).map((e,i)=><p key={i}>{e.factor}：{e.dataset==='institutional'&&e.unit==='股'?formatInstitutionalShares(e.value):typeof e.value==='number'?(e.unit==='張'?formatInstitutionalLotValue(e.value):e.unit==='股'?e.value.toLocaleString('zh-TW',{maximumFractionDigits:0}):e.value.toLocaleString('zh-TW',{maximumFractionDigits:2})):e.value}{e.dataset==='institutional'&&e.unit==='股'?'':e.unit} · {e.dataDate}{e.source&&` · ${e.source}`}</p>)}</div>)}{result.riskRadar.map(r=><p key={r.key}>{r.label}：{r.level} · {r.reason}</p>)}</details>}
 </div>;
}
