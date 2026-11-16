'use client';
import {useNasAnalytics} from '@/lib/nas-analytics-client';
import {sharedStockInstitutional} from '@/lib/shared-stock-institutional';
import {useMemo} from 'react';
import {integratedObservation} from '@/lib/integrated-observation';
import {formatPrice} from '@/lib/price-format';
import {formatInstitutionalShares} from '@/lib/institutional-units';
import './integrated-observation.css';
export function IntegratedObservation({data,fifteen,sixty}:{data:any;fifteen?:any;sixty?:any}){
 const {snapshot,stocks}=useNasAnalytics(),shared=useMemo(()=>sharedStockInstitutional(data,String(data?.id||""),snapshot,stocks),[data,snapshot,stocks]);
 const m=useMemo(()=>integratedObservation(shared,{fifteen,sixty}),[shared,fifteen,sixty]),price=(n:any)=>formatPrice(n,m.symbol),pct=(n:any)=>typeof n==='number'&&Number.isFinite(n)?n.toFixed(2)+'%':'—',max=Math.max(1,...m.twentyDays.map((r:any)=>Math.abs(r.total||0)));
 return <section className="integrated-observation panel" aria-label="綜合判讀與法人資金觀察">
 <div className="panel-head"><h2>綜合判讀</h2><span>資料驅動觀察</span></div>
 <div className="observation-body"><b className="observation-conclusion">{m.trend}</b><div className="observation-facts"><span>已確認事實</span>{m.facts.map(f=><p key={f.label}><b>{f.label}</b> {f.text} <small>{f.date}</small></p>)}<p>近期量能：{m.volumeRatio===null?'資料不足':`本期為前20期均量 ${m.volumeRatio.toFixed(2)} 倍`}</p></div>
 <div className="observation-model"><span>模型判讀</span><p>{m.cross}</p><p>缺口及均線位置為觀察依據，不代表突破已確立。</p></div>
 <section aria-label="支撐壓力位置"><h3>支撐壓力位置</h3><div className="observation-price-map"><div><small>最近參考支撐</small><b>{price(m.support)}</b><small>距現價 {pct(m.supportDistance)}</small></div><div className="observation-current"><small>目前價格</small><b>{price(m.price)}</b><small>TWD · {m.quoteDate||'資料不足'}</small></div><div><small>參考壓力</small><b>{price(m.resistance)}</b><small>距現價 {pct(m.resistanceDistance)}</small></div></div><p className="observation-caption">收盤跨越價位後，仍須觀察量能及後續 K 棒；不同價格口徑不交叉比較。</p>
 <details><summary>缺口區域及日期 · {m.gaps.length} 個已驗證未回補區</summary>{m.gaps.map(g=><p key={g.id}>{g.date} · {price(g.lower)}～{price(g.upper)} · {g.position==='support'?'現價下方支撐參考':g.position==='resistance'?'現價上方壓力參考':'現價位於區間'} · {g.status==='partial'?'部分回補':'未回補'}</p>)}{!m.gaps.length&&<p>目前沒有通過相鄰交易日與公司行動口徑驗證的未回補缺口。</p>}<p>{m.gapModel.unverified.length} 個候選區未通過完整驗證，未用於判讀。</p></details></section>
 <section aria-label="法人資金觀察"><h3>法人資金觀察</h3><p className="observation-caption">資料日 {m.institutionalDate||'尚無可信資料'} · 股數加總後換算整數張</p><div className="observation-periods">{m.periods.map(p=><div key={p.period}><b>{p.period}日</b><small>{p.complete?p.agreement:p.availableDays?`${p.availableDays}/${p.period} 日觀測${p.calendarVerified?' · 部分期間':' · 日曆待核驗'}`:`僅取得 0/${p.period} 日`}</small>{p.investors.map((g,i)=><p key={g.label}><span>{g.label}</span><strong>{g.net!==null?formatInstitutionalShares(g.net):'資料不足'}</strong><small>{p.complete?'買超日比例':'已取得日買超比例'} {p.ratios[i].buyDayRatio!==null?pct(p.ratios[i].buyDayRatio!*100):'—'}</small></p>)}<small>{p.expectedDates[0]||'—'}～{p.expectedDates.at(-1)||'—'}</small></div>)}</div>
 <svg className="observation-mini-chart" viewBox="0 0 320 78" role="img" aria-label="20個預期交易日三大法人淨買賣超；空缺日期不補零"><line x1="0" x2="320" y1="39" y2="39" stroke="var(--mm-border)"/>{m.twentyDays.map((r:any,i:number)=>r.total===null?<line key={r.date} x1={i*16+7} x2={i*16+7} y1="36" y2="42" stroke="var(--mm-secondary)"><title>{r.date} 資料不足</title></line>:<rect key={r.date} x={i*16+2} width="11" y={r.total>=0?39-Math.abs(r.total)/max*32:39} height={Math.max(1,Math.abs(r.total)/max*32)} fill={r.total>0?'var(--mm-coral)':r.total<0?'var(--mm-mint)':'var(--mm-secondary)'}><title>{r.date} {formatInstitutionalShares(r.total)}</title></rect>)}</svg></section>
 <details><summary>已確認訊號、資料不足與交易風險</summary><p>指標日 {m.indicatorDate||'—'}；報價日 {m.quoteDate||'—'}。</p>{m.missing.map(r=><p key={r}>資料不足：{r}</p>)}{m.risks.map(r=><p key={r}>風險：{r}</p>)}<p>{m.modelRules}</p><p>沿用既有七步研究與 60／20／10／5／3 日資料窗口；這裡不新增未經定義的八階段或914交易規則。</p></details></div></section>;
}
