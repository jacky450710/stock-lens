'use client';
import {useMemo,useState} from 'react';
import {CandleChart} from './candle-chart';
import type {ResonanceModel,ResonanceZone} from '@/lib/cdp-resonance';
import {formatIntradayPrice as formatPrice} from '@/lib/intraday-chart-presentation';
import {chartTimeLabel,type HourBar} from '@/lib/intraday-candles';
export default function ResonanceChart({model,zone,onPick,currentPrice}:{model:ResonanceModel;zone:ResonanceZone|null;onPick:(z:ResonanceZone)=>void;currentPrice:number}){
 const [hover,setHover]=useState<number|null>(null),[enabled,setEnabled]=useState(['m5','m10','m20','m60']);
 const availablePeriods=[5,10,20,60].filter(period=>model.availableMa.includes('MA'+period));
 const chart=useMemo(()=>({id:model.reference?.symbol||model.bars.at(-1)?.symbol,bars:model.bars,analysis:{modeLabel:model.reference?'60 分共振 K':'60 分 K',m5:model.ma.MA5,m10:model.ma.MA10,m20:model.ma.MA20,m60:model.ma.MA60}}),[model]);
 if(!model.bars.length)return <p className="visual-empty">目前沒有可驗證的已完成 60 分 K。</p>;
 return <div className="resonance-detail" aria-label={model.reference?"60 分共振詳圖":"60 分走勢詳圖"}>
  <div className="resonance-ma-controls" role="group" aria-label="60 分均線顯示">
   {availablePeriods.map(period=>{
    const key='m'+period;
    return <button key={key} type="button" aria-pressed={enabled.includes(key)}
     onClick={()=>setEnabled(old=>old.includes(key)?old.filter(value=>value!==key):[...old,key])}>MA{period}</button>;
   })}
   {!model.availableMa.includes('MA60')&&<small className="resonance-ma-note">
    MA60 需至少 60 根已完成 K 棒，目前 {model.bars.length} 根。
   </small>}
  </div>
  <CandleChart data={chart} count={Math.min(80,model.bars.length)} hoverIndex={hover} onHover={setHover} overlays={model}
   visibleMa={availablePeriods.map(period=>'m'+period).filter(key=>enabled.includes(key))} focusZone={zone} currentPrice={currentPrice}/>
  <p className="visual-note">已完成 60 分 K · 台北時間 · {model.provisionalBars.length?'另有未完成 K，僅暫估，不參與確認。':''}</p>
  {model.reference&&<>
  {model.provisionalBars.length>0&&<details><summary>查看盤中暫估 K（不參與判讀）</summary>{model.provisionalBars.map((b:HourBar)=><p key={b.startTime}>{chartTimeLabel(b.startTime)} · 收 {formatPrice(b.close,model.reference!.symbol)} · provisional</p>)}</details>}
  <div className="resonance-zone-list">{model.zones.map(z=><button key={z.zoneId} aria-pressed={z.zoneId===zone?.zoneId} onClick={()=>onPick(z)}><b>{z.anchorCdpLevel} × {z.anchorMa||'已確認轉折'}</b><span>{formatPrice(z.lowerBound,z.symbol)}～{formatPrice(z.upperBound,z.symbol)} · {z.direction}</span></button>)}</div>
  {zone&&<details open className="resonance-evidence"><summary>共振形成依據</summary><p>{zone.strength} · {zone.lifecycleStatus} · {zone.evidenceGroupCount} 類價格依據（均線合計只算一類）</p>{zone.evidence.map(e=><div key={e.id}><span>{e.label}{e.group==='ma'&&e.label!==zone.anchorMa?' 輔助':''}</span><b>{formatPrice(e.price,zone.symbol)}</b></div>)}<p>形成於 {chartTimeLabel(zone.createdAt)}；事件只使用當時已完成的 K 棒。</p><p>{zone.anchorMa==='MA60'?'MA60 為均線主軸；其他均線保留真實價位。':zone.anchorMa?`${zone.anchorMa} 為現有最長有效均線；MA60 未參與本區。`:'本區由已確認轉折提供價格依據。'}</p><p>容許距離 {formatPrice(zone.tolerance,zone.symbol)}，依 ATR、tick 與上限限制；未宣稱最佳參數。</p></details>}
  <details><summary>突破／跌破／回測紀錄</summary>{[...model.zones,...model.history].flatMap(z=>z.events.map((e,i)=><p key={z.zoneId+i}>{chartTimeLabel(e.time)} · {e.type} · 收盤 {formatPrice(e.close,z.symbol)}</p>))}{![...model.zones,...model.history].some(z=>z.events.length)&&<p>尚未確認突破、跌破或回測事件。</p>}</details>
  <details><summary>最近三高、三低與確認時間</summary>{(['high','low'] as const).map(type=><div key={type}><h4>{type==='high'?'已確認高點':'已確認低點'}</h4>{model.pivots.filter(p=>p.type===type).map((p,i)=><p key={p.pivotTime}>{type==='high'?'高':'低'}{i+1} · {formatPrice(p.price,model.reference!.symbol)} · {chartTimeLabel(p.pivotTime)}<br/>確認於 {chartTimeLabel(p.confirmedAt)}</p>)}</div>)}</details>
  </>}
 </div>;
}
