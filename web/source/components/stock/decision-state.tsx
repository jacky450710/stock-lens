'use client';
import {formatInstitutionalLotValue,formatInstitutionalShares} from '@/lib/institutional-units';

import {useMemo} from 'react';
import {decisionEngine} from '@/lib/decision-engine';
import type {decisionOverview} from '@/lib/decision-scoring';
const factorNames:Record<string,string>={trend:'趨勢',momentum:'動能',institutional:'法人籌碼',etf:'ETF 方向',fundamentals:'基本面',risk:'風險調整'};
export function DecisionState({data,overview,compact=false}:{data:any;overview:ReturnType<typeof decisionOverview>;compact?:boolean}){
 const result=useMemo(()=>decisionEngine(data,overview),[data,overview]),flow=result.capitalFlowNarrative,energy=result.bullBearEnergy;
 const periods=flow.periods.filter(period=>period.sums).slice(0,4);
 const headlines=flow.headlines.map(({label,direction})=>({
  label:label.replace(/，中期資料不足|部分資料/g,''),direction,
 })).filter(({label})=>label!=='ETF 持股方向待確認');
 const energyTone=energy.state.includes('偏多')?'bullish':/偏空|轉弱/.test(energy.state)?'bearish':'neutral';
 return <div className="decision-state-blocks" aria-label="資金與風險觀察">
  <section className="decision-state-section">
   <h3>主力語意</h3>
   <div className="decision-pills">{headlines.map(({label,direction})=><span key={label} className="decision-pill" data-direction={direction}>{label}</span>)}
    {flow.streak>1&&<span className="decision-pill">同向連續 {flow.streak} 日</span>}
   </div>
   {periods.length>0&&<dl className="decision-flow-periods">{periods.map(({days,sums})=>{
    const value=sums!.total;
    return <div key={days}><dt>{days} 日・{value>0?'買超':value<0?'賣超':'持平'}</dt><dd data-direction={value>0?'bullish':value<0?'bearish':'neutral'}>{formatInstitutionalShares(value)}</dd></div>;
   })}</dl>}
   {flow.institutionalDate&&<p className="decision-date">法人資料日 {flow.institutionalDate}</p>}
  </section>
  <section className="decision-state-section">
   <h3>多空能量</h3>
   <small className="reading-key">分數越高，短中期偏多訊號越多。風險升高會扣分。</small>
   {energy.score===null?<p>暫無明確能量訊號</p>:<>
    <div className="decision-energy-score"><strong>{energy.score}<small> / 100</small></strong><span className="decision-pill" data-direction={energyTone}>{energy.state}</span></div>
    <progress className="decision-energy-meter" value={energy.score} max={100} data-direction={energyTone} aria-label="多空能量"/>
   </>}
   {!compact&&<div className="decision-energy-factors">{(['bullishFactors','bearishFactors'] as const).map(key=>{
    const bullish=key==='bullishFactors';
    return <div key={key} data-direction={bullish?'bullish':'bearish'}>
     <h4>{bullish?'多方因子':'空方因子'}</h4>
     {energy[key].length?<ul>{energy[key].slice(0,3).map(f=><li key={f.key}><b>{factorNames[f.key]}</b><span>{f.score}<small> / 100</small></span></li>)}</ul>:<p>無明顯因子</p>}
    </div>;
   })}</div>}
  </section>
  {!compact&&<section className="decision-state-section"><h3>風險雷達</h3>{result.visibleRisks.length?
   <div className="decision-risk-list">{result.visibleRisks.map(r=><div key={r.key} className="decision-risk" data-risk={r.level}><div><b>{r.label}</b><span className="decision-pill">{r.level}風險</span></div><p>{r.reason}</p></div>)}</div>
   :<p>暫無可判定的風險訊號</p>}</section>}
  {!compact&&<details className="decision-details"><summary>查看資金、能量與風險依據</summary><p>缺漏資料不填 0；未通過驗證的資料不參與。部分或最近有效資料會降低完整度。ETF 僅代表持股方向。</p>{energy.completeness.map(c=><p key={c.key}>{({rawPrice:'行情',institutional:'法人',etf:'ETF',revenue:'營收',valuation:'估值'} as Record<string,string>)[c.key]}：{c.status==='complete'?'完整':c.status==='partial'?'部分／最近有效資料':'尚無資料'}{c.dataDate&&` · ${c.dataDate}`}</p>)}{flow.narratives.map((n,i)=><div key={n.label+i}><h4>{n.label} · {n.direction==='bullish'?'偏多':n.direction==='bearish'?'偏空':'中性'}</h4><p>訊號強度 {n.strength===null?'待補':n.strength+' / 100'}</p></div>)}{energy.factors.map(f=><div key={f.key}><h4>{factorNames[f.key]} · {f.score} / 100 · 權重 {Math.round(f.normalizedWeight*100)}%</h4><p>{f.reason}</p>{f.evidence.slice(0,3).map((e,i)=><p key={i}>{e.factor}：{e.dataset==='institutional'&&e.unit==='股'?formatInstitutionalShares(e.value):typeof e.value==='number'?(e.unit==='張'?formatInstitutionalLotValue(e.value):e.unit==='股'?e.value.toLocaleString('zh-TW',{maximumFractionDigits:0}):e.value.toLocaleString('zh-TW',{maximumFractionDigits:2})):e.value}{e.dataset==='institutional'&&e.unit==='股'?'':e.unit} · {e.dataDate}{e.source&&` · ${e.source}`}</p>)}</div>)}{result.riskRadar.map(r=><p key={r.key}>{r.label}：{r.level} · {r.reason}</p>)}</details>}
 </div>;
}
