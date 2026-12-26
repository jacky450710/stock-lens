'use client';
import {selectStockPool} from '@/lib/market-session';
import {useMemo,useState} from 'react';
import {sectorFlowDetail,sortSectorMembers,type SectorMemberSort,type FundDay,type FundInvestor} from '@/lib/fund-sector-model';
import {sectorMemberPrices} from '@/lib/nas-fund-flow';
import type {TodaySnapshot,TodayStock} from '@/lib/today-dashboard-model';
import {QUADRANTS} from '@/lib/fund-bubble-layout';
const money=(v:number|null)=>v===null?'—':v!==0&&Math.abs(v)<.005?`${v>0?'+':'−'}<0.01億`:`${v>0?'+':''}${v.toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2})}億`;
const tone=(v:number|null)=>v!==null&&v>0?'red':v!==null&&v<0?'green':'';
const signed=(v:number)=>(v>0?'+':'')+v.toFixed(2);
export function SectorFlowDetail({name,quadrant,days,date,kind,onPick,period,onPeriodChange,snapshot,stocks,latestDate}:{
 snapshot?:TodaySnapshot|null;stocks:TodayStock[];latestDate:string;
 period:1|5|10|20;onPeriodChange:(p:1|5|10|20)=>void;name:string;quadrant:string;days:FundDay[];date:string;kind:FundInvestor;onPick:(id:string)=>void}){
 const [sort,setSort]=useState<SectorMemberSort>('amount'),[hover,setHover]=useState<string|null>(null),[selectedDate,setSelectedDate]=useState<string|null>(null),
 models=useMemo(()=>[1,5,10,20].map(p=>sectorFlowDetail(name,days,date,p,kind)),[name,days,date,kind]),
 model=useMemo(()=>selectedDate?sectorFlowDetail(name,days,selectedDate,1,kind):models.find(m=>m?.period===period),[name,days,selectedDate,kind,models,period]),
 daily=models[0]?.daily||[],active=daily.find(d=>d.date===hover)||daily.at(-1),max=Math.max(.01,...daily.map(d=>Math.abs(d.amount||0))),
 replayDate=selectedDate??(date===latestDate?undefined:date),
 priced=useMemo(()=>sectorMemberPrices(model?.members??[],snapshot,stocks,replayDate),[model,snapshot,stocks,replayDate]),
 members=useMemo(()=>sortSectorMembers(priced,sort),[priced,sort]),
 memberMax=Math.max(.01,...members.map(r=>Math.abs(r.amount||0))),phase=QUADRANTS.some(q=>q.id===quadrant)&&model?.amount!=null&&model.amount!==0?(model.amount>0?(['加速流入','流出放緩'].includes(quadrant)?'加速流入':'流入放緩'):(['加速流入','流出放緩'].includes(quadrant)?'流出放緩':'加速流出')):null,q=QUADRANTS.find(q=>q.id===phase);
 if(!model)return <p role="status">此板塊尚無可核對的資料。</p>;
 return <div className="sector-flow-detail"><header className="sector-detail-header"><div className="sector-title-row"><h3>{name}</h3><b className="sector-state">{q?.label||'歷史待齊'} · {q?.hint||'無法判定加速度'}</b></div><p>{model.definition.description}</p></header>
 <div className="sector-period-cards" role="group" aria-label="法人資金期間">{models.map(m=>m&&<button key={m.period} aria-pressed={!selectedDate&&period===m.period} onClick={()=>{onPeriodChange(m.period as 1|5|10|20);setHover(null);setSelectedDate(null)}}><span>{m.period===1?'今日':`近 ${m.period} 日`}</span><strong className={tone(m.amount)}>{money(m.amount)}</strong><small>{m.complete?'期間完整':`已知小計 · 完整 ${m.completeMembers}/${m.total} 檔 · ${m.availableDates}/${m.period} 日`}</small></button>)}</div>
 <p className="sector-source-note">{kind==='total'?'三大法人':kind==='foreign'?'外資':kind==='trust'?'投信':'自營商'}淨買賣超股數 × 截至 {selectedDate||date} 最近可取得收盤價估算。研究板塊可重疊，金額不可跨板塊相加。</p>
 {selectedDate&&<p role="status">檢視 {selectedDate} 單日；貢獻來源與成分股均同步此日。點選期間卡返回最新期間。</p>}
 <section className="sector-contributors" aria-label="資金主要貢獻來源">{[{label:model.leader?`主要來自 ${model.leader.name}`:'主要貢獻尚無資料',amount:model.leader?.amount??null,ratio:model.leaderShare},{label:`其他 ${Math.max(0,model.total-(model.leader?1:0))} 檔`,amount:model.otherAmount,ratio:model.otherShare}].map(row=><div key={row.label}><p><span>{row.label}</span><strong className={tone(row.amount)}>{money(row.amount)}</strong></p><div className="sector-progress"><i className={tone(row.amount)} style={{width:`${row.ratio*100}%`}}/></div></div>)}<small>橫條為已知成分股絕對淨額占比；未知資料未計入。</small></section>
 <p className="sector-trend">{model.streak?`資金連續${(daily.at(-1)?.amount||0)>0?'流入':'流出'} ${model.streak} 天`:'完整連續流向尚不足'} · {q?.hint||'加速度待齊'} · 成分股等權漲跌 <b className={tone(model.priceChange)}>{model.priceChange===null?'—':`${model.priceChange>0?'+':''}${model.priceChange.toFixed(2)}%`}</b>（{model.priceChangeCoverage}/{model.total} 檔）</p>
 <section className="sector-daily"><div className="sector-section-heading"><h4>每日買賣超</h4><strong className={tone(active?.amount??null)}>{active?.date.slice(5).replace('-','/')} {money(active?.amount??null)}</strong></div><div className="sector-bars" role="group" aria-label="最近可取得20個交易日法人估算淨額">{daily.map((d,i)=><button key={d.date} className={`${(selectedDate?d.date===selectedDate:i>=daily.length-period)?'selected-period':''} ${hover===d.date?'active':''}`} onFocus={()=>setHover(d.date)} onMouseEnter={()=>setHover(d.date)} onClick={()=>{setHover(d.date);setSelectedDate(d.date)}} aria-label={`${d.date} ${money(d.amount)}；${d.covered}/${d.total}檔`}><span className="sector-bar-axis"/>{d.amount!==null?<i className={tone(d.amount)} style={{height:`${Math.max(d.amount===0?1:2,Math.abs(d.amount)/max*44)}%`,top:d.amount>=0?`${50-Math.max(1,Math.abs(d.amount)/max*44)}%`:'50%'}}/>:<span className="sector-bar-missing">—</span>}<span className="sector-bar-caption">{i===0||i===daily.length-1||i===daily.length-period?d.date.slice(5).replace('-','/'):''}</span></button>)}</div><div className="sector-chart-legend"><span className="red">■ 法人買</span><span className="green">■ 法人賣</span><span>金額以最新可取得收盤價估算</span></div><small>取得 {daily.length}/20 個交易日；空白為無可信資料，非零交易。各日 {daily.length?Math.min(...daily.map(d=>d.covered)):0}～{Math.max(...daily.map(d=>d.covered),0)}/{model.total} 檔；右側標示所選期間。</small></section>
 <section className="sector-members"><div className="sector-section-heading"><h4>成分股 {model.total} 檔 · {selectedDate?`${selectedDate} 單日`:period===1?'今日':`近${period}日`}淨買賣超</h4><div role="group" aria-label="成分股排序"><button aria-pressed={sort==='amount'} onClick={()=>setSort('amount')}>買超 ↓</button><button aria-pressed={sort==='sell'} onClick={()=>setSort('sell')}>賣超 ↓</button><button aria-pressed={sort==='change'} onClick={()=>setSort('change')}>漲跌 ↓</button></div></div>
 {members.map(r=><button className="sector-member" key={r.id} onClick={()=>{selectStockPool(members.map(r=>r.id),name);onPick(r.id);}}><span><b>{r.name} <small>{r.id}</small></b>
  <small className="sector-member-quote">
   {r.price===null?'—':<>
    <span>{r.price.toLocaleString('zh-TW')}{r.priceDate&&r.priceDate!==(selectedDate??date)?' ('+r.priceDate.slice(5).replace('-','/')+')':''}</span>
    <em className={tone(r.changePct??r.change)}>
     {r.change!==null?signed(r.change)+' · ':''}{r.changePct===null?'—':signed(r.changePct)+'%'}
    </em>
   </>}
  </small>{r.note&&<small>{r.note}</small>}</span>
  <span className="sector-member-amount"><strong className={tone(r.amount)}>{money(r.amount)}</strong><small>{r.complete?'完整':`${r.availableDays}/${period} 日 · 已知小計`}</small></span><span className="sector-member-track"><i className={tone(r.amount)} style={{width:`${Math.abs(r.amount||0)/memberMax*100}%`}}/></span></button>)}</section></div>;
}
