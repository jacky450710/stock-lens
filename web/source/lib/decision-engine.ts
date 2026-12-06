import {institutionalPeriods} from './institutional-periods';
import {movingAverageRisk} from './moving-average-risk';
import {validDate,latestCompletedDate} from './data-integrity';
import {resolveStockData} from './stock-resolved';
import {decisionOverview} from './decision-scoring';
import {revenueSeries} from './revenue-series';

export const DECISION_ENGINE_CONFIG=Object.freeze({version:'phase-2b-resolved-v2',weights:{trend:25,momentum:25,institutional:25,etf:10,fundamentals:5,risk:10},qualityWeights:{rawPrice:25,institutional:25,etf:20,revenue:15,valuation:15},periods:[1,3,5,10,20,30,60],minimumEnergyFactors:1,minParticipation:.003,dominance:.55,mediumRisk:35,highRisk:65,energyStates:[80,65,45,30],deviationScale:6,pressureRange:3,volumeBaseline:20,volumeExpansion:1.5});
export const CAPITAL_NARRATIVE_LABELS=['外資主導','投信主導','自營商主導','土洋合作','三大法人同步偏多','三大法人同步偏空','法人籌碼與股價同步轉強','法人籌碼領先價格','價漲但法人減碼','價跌但法人加碼','籌碼背離','ETF 同步加碼','ETF 同步減碼','主動 + 被動 ETF 共振','資金訊號不明顯'] as const;
type Direction='bullish'|'bearish'|'neutral';
export type Evidence={dataset:string;factor:string;value:number|string;unit:string;dataDate:string|null;source:string|null;formula:string};
export type Narrative={label:string;direction:Direction;strength:number|null;reasons:string[];evidence:Evidence[]};
export type Risk={key:string;label:string;level:'低'|'中'|'高'|'待補';score:number|null;reason:string;evidence:Evidence[]};
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const clamp=(n:number)=>Math.max(0,Math.min(100,n));
const mean=(a:number[])=>a.length?a.reduce((n,v)=>n+v,0)/a.length:null;
const pct=(a:number,b:number)=>b>0?(a/b-1)*100:null;
const sign=(v:number)=>v>0?'bullish':v<0?'bearish':'neutral';
const average=(values:{score:number;weight:number}[])=>values.length?Math.round(values.reduce((n,v)=>n+v.score*v.weight,0)/values.reduce((n,v)=>n+v.weight,0)):null;
const energyState=(n:number|null)=>{const [strong,bull,neutral,bear]=DECISION_ENGINE_CONFIG.energyStates;return n===null?'資料待補':n>=strong?'強勢偏多':n>=bull?'偏多':n>=neutral?'中性震盪':n>=bear?'偏空':'明顯轉弱'};

/** Pure, deterministic rules. The original comprehensive score remains unchanged. */
export function decisionEngine(data:any,overview=decisionOverview(data)){
 data=resolveStockData(data);
 const cfg=DECISION_ENGINE_CONFIG,validations=overview.diagnostics.validations,ds=data?.datasets||{};
 const trusted=(key:string)=>(key==='rawPrice'?data.resolvedQuoteData.validation:validations[key])?.valid===true&&!(key==='rawPrice'?data.resolvedQuoteData.validation:validations[key])?.publicationFailed;
 const bars:any[]=data.resolvedPriceSeries.validation.valid&&!data.resolvedPriceSeries.validation.publicationFailed?(data?.bars||[]):[],last=data.daily||bars.at(-1),technical=bars.length?data.resolvedTechnicalData:null;
 const rawDays=data.resolvedInstitutionalData.value.days||[];
 const days:any[]=trusted('institutional')?rawDays.map((r:any)=>({...r,date:r.date||r.tradeDate,trust:r.trust??r.investmentTrust,total:r.total??r.totalInstitutional})).filter((r:any)=>validDate(r.date)&&r.date<=latestCompletedDate()).sort((a:any,b:any)=>a.date.localeCompare(b.date)):[];
 const evidence=(dataset:string,factor:string,value:number|string,unit:string,dataDate:string|null,formula:string):Evidence=>({dataset,factor,value,unit,dataDate,source:ds[dataset]?.source||null,formula});
 const observedWindows=institutionalPeriods(days,data.resolvedInstitutionalData.value.calendarDates||[],days.at(-1)?.date||'',!!data.resolvedInstitutionalData.value.calendarDates?.length);
 const periods=cfg.periods.map(n=>{const window=observedWindows.find(w=>w.period===n)!,rows=days.filter(r=>window.dates.includes(r.date)),complete=window.complete;if(!complete)return {netRatio914:null,days:n,status:rows.length?'partial':'missing',count:rows.length,sums:null,ratio:null,evidence:[] as Evidence[]};const sums=Object.fromEntries(['foreign','trust','dealer','total'].map(k=>[k,rows.reduce((sum:number,r:any)=>sum+r[k],0)]));const matched=rows.map((r:any)=>bars.find((b:any)=>b.date===r.date)),volume=matched.every(Boolean)?matched.reduce((sum:number,b:any)=>sum+b.volume,0):null;return {netRatio914:window.model914,days:n,status:'complete',count:n,sums,ratio:volume&&volume>0?sums.total/volume:null,evidence:Object.entries(sums).map(([key,value])=>evidence('institutional',`${n} 日 ${key}`,value,'股',rows.at(-1).date,'最近 N 個有效法人交易日累計；不以日曆日補值'))};});
 const lastInstitution=days.at(-1),availableGroups=['foreign','trust','dealer'].filter(k=>finite(lastInstitution?.[k])),limitedNet=availableGroups.length?availableGroups.reduce((n,k)=>n+lastInstitution[k],0):null,limitedVolume=bars.find(b=>b.date===lastInstitution?.date)?.volume;
 const p1=periods.find(p=>p.days===1)!,p5=periods.find(p=>p.days===5)!,p10=periods.find(p=>p.days===10)!,instDate=days.at(-1)?.date||null;
 const aligned=bars.filter(b=>instDate&&b.date<=instDate),price5=aligned.length>=6&&aligned.at(-1)?.date===instDate?pct(aligned.at(-1).close,aligned.at(-6).close):null;
 const netDirection=p5.sums&&p10.sums&&p1.sums&&p5.ratio!==null&&Math.abs(p5.ratio)>=cfg.minParticipation&&Math.sign(p5.sums.total)===Math.sign(p10.sums.total)?Math.sign(p5.sums.total):0;
 let streak=0;for(const r of [...days].reverse()){if(!finite(r.total)||Math.sign(r.total)!==netDirection||!netDirection)break;streak++;}
 const instStrength=p5.sums&&p10.sums&&p1.sums&&p5.ratio!==null?Math.round(clamp((Math.abs(p5.ratio)/cfg.minParticipation)*20+Math.min(streak,5)*8+(Math.sign(p1.sums.total)===netDirection&&netDirection?20:0))):null;
 const instEvidence=[...p1.evidence,...p5.evidence,...p10.evidence];
 if(finite(price5))instEvidence.push(evidence('rawPrice','法人同期 5 日價格變化',price5,'%',instDate,'以法人資料日對齊收盤，close/5 個有效交易日前 close − 1'));
 const etf=data.resolvedEtfData.value,etfValid=etf?.validation?.valid===true&&!etf.validation.publicationFailed&&etf.symbol===String(data?.id)&&finite(etf.coverage)&&etf.coverage>0;
 const etfFunds:any[]=etfValid?(etf.funds||[]).filter((f:any)=>f.comparable===true&&['verified-no-share-action','adjusted'].includes(f.adjustmentStatus)&&validDate(f.currentDate)&&validDate(f.previousDate)&&f.currentDate<=latestCompletedDate()&&f.previousDate<f.currentDate&&f.currentDate+' → '+f.previousDate===etf.currentDate+' → '+etf.previousDate&&finite(f.sharesDelta)&&finite(f.weightDelta)&&((f.sharesDelta>0&&f.direction==='buy')||(f.sharesDelta<0&&f.direction==='sell')||(f.sharesDelta===0&&f.direction==='unchanged'))):[];
 const buys=etfFunds.filter(f=>f.direction==='buy'),sells=etfFunds.filter(f=>f.direction==='sell');
 const etfEvidence:Evidence[]=etfFunds.map(f=>({dataset:'etf',factor:f.etfCode+' 持股方向',value:f.sharesDelta,unit:'股',dataDate:f.currentDate,source:f.source||null,formula:'經完整 pair 與公司行動檢查之 Current shares − Previous shares；非逐筆成交'}));
 const etfPriceBars=bars.filter(b=>etf?.currentDate&&b.date<=etf.currentDate),etfBefore=bars.find(b=>b.date===etf?.previousDate),etfReturn=etfBefore&&etfPriceBars.at(-1)?.date===etf.currentDate?pct(etfPriceBars.at(-1).close,etfBefore.close):null;
 const etfDirection=buys.length>sells.length?1:sells.length>buys.length?-1:0,etfStrength=etfFunds.length?Math.round(Math.abs(buys.length-sells.length)/etfFunds.length*100):null;
 const narratives:Narrative[]=[],add=(label:string,direction:Direction,reasons:string[],facts=instEvidence,strength=instStrength)=>narratives.push({label,direction,strength,reasons,evidence:facts});
 if(netDirection&&p5.sums&&p10.sums){const totals=['foreign','trust','dealer'].map(k=>Math.abs(p5.sums![k])),sum=totals.reduce((n,v)=>n+v,0);for(const [index,key,label]of [[0,'foreign','外資主導'],[1,'trust','投信主導'],[2,'dealer','自營商主導']] as const)if(sum>0&&totals[index]/sum>=cfg.dominance&&Math.sign(p5.sums[key])===netDirection&&Math.sign(p10.sums[key])===netDirection)add(label,sign(netDirection),[`${label.slice(0,-2)} 5 日與 10 日累計同向`, `三大法人已連續 ${streak} 個有效交易日${netDirection>0?'買超':'賣超'}`]);
  if(p5.sums.foreign>0&&p10.sums.foreign>0&&(p5.sums.trust>0&&p10.sums.trust>0||p5.sums.dealer>0&&p10.sums.dealer>0))add('土洋合作','bullish',['外資與本土法人 5 日、10 日累計同向買超']);
  if(['foreign','trust','dealer'].every(k=>Math.sign(p5.sums![k])===netDirection&&Math.sign(p10.sums![k])===netDirection))add(netDirection>0?'三大法人同步偏多':'三大法人同步偏空',sign(netDirection),['外資、投信、自營商 5 日與 10 日累計同向']);
  if(finite(price5)){if(netDirection>0&&price5>0)add('法人籌碼與股價同步轉強','bullish',['法人 5 日與 10 日買超，法人同期價格上升']);if(netDirection>0&&price5<=0)add('法人籌碼領先價格','bullish',['法人多期累計買超，但同期價格尚未轉強']);if(netDirection<0&&price5>0)add('價漲但法人減碼','bearish',['法人同期價格上升，但 5 日與 10 日法人累計賣超']);if(netDirection>0&&price5<0)add('價跌但法人加碼','bullish',['法人同期價格下跌，但 5 日與 10 日法人累計買超']);if(netDirection*price5<0)add('籌碼背離',sign(netDirection),['法人多期方向與同期價格不同；需觀察是否延續']);}}
 // A partial 1-day window is evidence, not proof of a sustained 5/10-day leader.
 const partialPeriod=[...periods].reverse().find(p=>p.sums&&p.status==='complete');
 if(!netDirection&&partialPeriod?.sums&&partialPeriod.sums.total!==0){
  const n=partialPeriod.days,direction=Math.sign(partialPeriod.sums.total),same=['foreign','trust','dealer'].every(k=>Math.sign(partialPeriod.sums![k])===direction);
  add(`法人${direction>0?'偏多':'偏空'}，中期資料不足`,sign(direction),[`${n===1?'最近有效法人日':n+' 個有效法人交易日'}${direction>0?'買超':'賣超'}${same?'，三大法人同向':''}`,'5／10 日尚未齊全，僅作有限判讀'],partialPeriod.evidence,partialPeriod.ratio===null?null:Math.round(clamp(Math.abs(partialPeriod.ratio)/cfg.minParticipation*20)));
 }
 if(!narratives.length&&!partialPeriod&&finite(limitedNet)&&limitedNet!==0)add('法人部分資料'+(limitedNet>0?'偏多':'偏空'),sign(limitedNet),['最近有效法人日僅取得部分法人，不能代表三大法人合計','中期資料不足，僅作有限判讀'],availableGroups.map(k=>evidence('institutional',k+' 單日淨買賣',lastInstitution[k],'股',lastInstitution.date,'僅使用已取得法人；不以 0 補缺漏')),null);
 const uncertainEtf=(etfValid?etf.funds||[]:[]).filter((f:any)=>f.comparable===true&&f.adjustmentStatus==='unverified'&&validDate(f.currentDate)&&validDate(f.previousDate)&&f.previousDate<f.currentDate&&f.currentDate<=latestCompletedDate()&&finite(f.sharesDelta));
 if(uncertainEtf.length)add('ETF 持股方向待確認','neutral',[`${uncertainEtf.length} 檔完整 ETF pair 已取得持股股數差分`,'公司行動檢查尚未完整，不將股數變化解讀為資金買賣'],uncertainEtf.map((f:any)=>evidence('etf',f.etfCode+' 持股股數變化',f.sharesDelta,'股',f.currentDate,'Current shares − Previous shares；公司行動未確認，不作資金方向評分')),null);
 if(buys.length===1&&!sells.length||sells.length===1&&!buys.length)add('ETF '+(buys.length?'加碼':'減碼')+'方向',buys.length?'bullish':'bearish',['1 檔已驗證 ETF 增減方向，尚不足以稱為同步共振'],etfEvidence,etfStrength);
 if(buys.length&&sells.length)add('ETF 方向分歧','neutral',[`${buys.length} 檔加碼、${sells.length} 檔減碼；完整 pair 的持股方向不同`],etfEvidence,etfStrength);
 if(buys.length>=2)add('ETF 同步加碼','bullish',[`${buys.length} 檔完整 ETF 同期加碼方向；${etf.previousDate} 至 ${etf.currentDate}`],etfEvidence,etfStrength);
 if(sells.length>=2)add('ETF 同步減碼','bearish',[`${sells.length} 檔完整 ETF 同期減碼方向；${etf.previousDate} 至 ${etf.currentDate}`],etfEvidence,etfStrength);
 for(const [funds,dir]of [[buys,'bullish'],[sells,'bearish']] as const)if(funds.some(f=>f.kind==='active')&&funds.some(f=>f.kind==='passive'))add('主動 + 被動 ETF 共振',dir,[`主動與被動 ETF 同期${dir==='bullish'?'加碼':'減碼'}方向；不代表實際成交`],etfEvidence,etfStrength);
 if(!narratives.length)add('資金訊號不明顯','neutral',[p5.sums&&p10.sums?'多期資金方向尚未形成一致訊號':'法人 1／5／10 日資料待補，暫不判定主導資金'],instEvidence,instStrength);
 const riskRadar:Risk[]=[],risk=(key:string,label:string,score:number|null,reason:string,facts:Evidence[]=[])=>riskRadar.push({key,label,score:score===null?null:Math.round(clamp(score)),level:score===null?'待補':score>=cfg.highRisk?'高':score>=cfg.mediumRisk?'中':'低',reason,evidence:facts});
 const close=last?.close,ma20=technical?.m20.at(-1),deviation=finite(close)&&finite(ma20)?pct(close,ma20):null;
 const pressure=technical&&last&&technical.resistance>=last.close?pct(technical.resistance,last.close):null;
 const volumeBase=bars.length>cfg.volumeBaseline?mean(bars.slice(-21,-1).map(b=>b.volume)):null,volumeRatio=volumeBase&&volumeBase>0?last.volume/volumeBase:null;
 const shortReturn=bars.length>=6?pct(close,bars.at(-6).close):null;
 const priceFacts=[finite(deviation)?evidence('rawPrice','相對 MA20 乖離',deviation,'%',last.date,'close/MA20 − 1'):null,finite(pressure)?evidence('rawPrice','距離壓力',pressure,'%',last.date,'resistance/close − 1'):null,finite(volumeRatio)?evidence('rawPrice','20 日量比',volumeRatio,'倍',last.date,'volume/前 20 有效交易日平均 volume'):null,finite(shortReturn)?evidence('rawPrice','5 日價格變化',shortReturn,'%',last.date,'close/5 個有效交易日前 close − 1'):null].filter(Boolean) as Evidence[];
 const chaseParts=[finite(deviation)?clamp(Math.max(0,deviation)*cfg.deviationScale):null,finite(pressure)?clamp(100-pressure*100/cfg.pressureRange):null,finite(volumeRatio)?clamp((volumeRatio-cfg.volumeExpansion)*40):null,finite(shortReturn)?clamp(Math.max(0,shortReturn)*10):null].filter(finite);
 risk('chase','追高風險',chaseParts.length>=3?mean(chaseParts):null,'綜合 MA20 乖離、壓力距離、量比與短期動能；不單憑上漲判斷',priceFacts);
 risk('pressure','壓力區風險',finite(pressure)?100-pressure*100/cfg.pressureRange:null,'距離近期已驗證價格壓力越近，需留意是否站穩',priceFacts);
 const divergences:string[]=[];if(finite(price5)&&netDirection&&price5*netDirection<0)divergences.push(price5>0?'價漲但法人多期減碼':'價跌但法人多期加碼');if(finite(etfReturn)&&etfDirection&&etfReturn*etfDirection<0)divergences.push(etfReturn>0?'價漲但 ETF 同期減碼方向':'價跌但 ETF 同期加碼方向');
 risk('capitalDivergence','籌碼背離',finite(price5)&&p5.sums&&p10.sums||finite(etfReturn)&&etfFunds.length?divergences.length?divergences.some(s=>s.startsWith('價漲'))?80:45:10:null,divergences.join('；')||'比較同期間價格與已驗證法人／ETF 方向',[...instEvidence,...etfEvidence]);
 risk('priceVolume','量價背離',finite(shortReturn)&&finite(volumeRatio)?shortReturn>0&&volumeRatio<.8?70:shortReturn<0&&volumeRatio>1.8?80:15:null,'短期上升但量縮，或短期下跌伴隨量能擴張',priceFacts);
 const returns=(b:any[])=>b.slice(1).map((v,i)=>pct(v.close,b[i].close)!).filter(finite),std=(v:number[])=>{const avg=mean(v)!;return Math.sqrt(mean(v.map(x=>(x-avg)**2))!)};
 const recentVol=bars.length>=41?std(returns(bars.slice(-21))):null,oldVol=bars.length>=41?std(returns(bars.slice(-41,-20))):null;
 risk('volatility','波動擴張',finite(recentVol)&&finite(oldVol)&&oldVol>0?(recentVol/oldVol-1)*80+20:null,'比較最近 20 與前 20 個有效交易日報酬率波動',finite(recentVol)&&finite(oldVol)?[evidence('rawPrice','波動度比率',oldVol>0?recentVol/oldVol:0,'倍',last.date,'近期 20 日 population std / 前 20 日 population std')]:[]);
 risk('institutionalWeakness','法人轉弱',p1.sums&&p5.sums&&p10.sums?netDirection<0?80:p5.sums.total<0||p1.sums.total<0&&p5.sums.total>0?45:10:partialPeriod?.sums?partialPeriod.sums.total<0?45:10:null,p5.sums&&p10.sums?'比較法人 1／5／10 日方向；單日轉賣只列觀察':'僅最近有效法人資料，不能推論中期轉弱',instEvidence);
 risk('etfWeakness','ETF 轉弱',etfFunds.length?100*sells.length/etfFunds.length:null,'完整且可比較的 ETF 同期減碼占比；不包含未知公司行動',etfEvidence);
 const revenue=trusted('revenue')?revenueSeries(data?.revenueHistory||ds.revenue?.value?.rows||[]):[],latestRevenue=revenue.at(-1),growthEntries=[['營收 YoY',latestRevenue?.yoy],['營收 MoM',latestRevenue?.mom]].filter((e):e is [string,number]=>finite(e[1])),growth=growthEntries.map(e=>e[1]);
 risk('fundamentalWeakness','基本面轉弱',growth.length?mean(growth.map(n=>clamp(30-n*3))):null,'依已公告營收年增與月增觀察，不使用推估營收',growthEntries.map(([label,n])=>evidence('revenue',label,n,'%',latestRevenue.month,'current/正確相鄰月或去年同月 − 1')));
 const maRisk=movingAverageRisk(bars),ma10=maRisk.breakdown,availableDeviations=maRisk.deviations.filter(d=>d.score!==null);
 risk('ma10Breakdown','MA10 跌破風險',ma10.score,ma10.labels,[...(ma10.ma!==null?[evidence('rawPrice','MA10',ma10.ma,'元',ma10.date,'最近 10 個有效收盤均價')]:[]),evidence('rawPrice','連續跌破有效收盤數',ma10.consecutive,'日',ma10.date,'僅已完成日 K；盤中觸及不確認')]);
 risk('maDeviation','均線乖離風險',availableDeviations.length?mean(availableDeviations.map(d=>d.score!)):null,'比較 MA5／10／20 乖離、近期歷史分布與波動；高於均線不等於高風險',maRisk.deviations.filter(d=>d.deviationPct!==null).map(d=>evidence('rawPrice','MA'+d.period+' 乖離',d.deviationPct!,'%',last?.date||null,'(有效收盤/MA − 1) × 100；歷史分布與波動共同確認')));
 const qualityKeys=Object.keys(cfg.qualityWeights) as (keyof typeof cfg.qualityWeights)[];
 const completeness=qualityKeys.map(key=>{const r=key==='etf'?data.resolvedEtfData:data.resolvedDatasets[key];const valid=key==='etf'?etfValid:trusted(key),ratio=valid?r.ratio:0;return {key,ratio,status:r.present?(ratio===1?'complete':'partial'):'missing',dataDate:r.dataDate||null}});
 const dataCompleteness=Math.round(completeness.reduce((n,c)=>n+c.ratio*cfg.qualityWeights[c.key],0));
 const factors:{key:string;score:number;weight:number;reason:string;evidence:Evidence[]}[]=[];
 for(const [key,required]of [['trend','rawPrice'],['momentum','rawPrice']] as const){const d=overview.dimensions.find(v=>v.key===key);if(d?.score!==null&&d?.score!==undefined&&trusted(required))factors.push({key,score:d.score,weight:cfg.weights[key],reason:d.reasons.slice(0,2).join('；'),evidence:priceFacts});}
 const fundamental=overview.dimensions.find(d=>d.key==='fundamentals'),fundSignals=(fundamental?.signals||[]).filter(s=>s.label.includes('營收')?trusted('revenue'):trusted('valuation'));if(fundSignals.length)factors.push({key:'fundamentals',score:Math.round(mean(fundSignals.map(s=>s.score))!),weight:cfg.weights.fundamentals,reason:fundSignals.map(s=>s.label).join('、'),evidence:[...riskRadar.at(-1)!.evidence,...fundSignals.filter(s=>!s.label.includes('營收')).map(s=>evidence('valuation',s.label,s.value,'',ds.valuation?.dataDate||null,s.formula))]});
 if(p1.sums&&p5.sums&&p10.sums&&p5.ratio!==null&&p10.ratio!==null)factors.push({key:'institutional',score:Math.round(clamp(50+p5.ratio*400+p10.ratio*200)),weight:cfg.weights.institutional,reason:'法人 1／5／10 日累計方向及同期成交股數占比',evidence:instEvidence});
 else if(partialPeriod?.sums)factors.push({key:'institutional',score:Math.round(clamp(partialPeriod.ratio!==null?50+partialPeriod.ratio*400:50+50*['foreign','trust','dealer'].reduce((n,k)=>n+Math.sign(partialPeriod.sums![k]),0)/3)),weight:cfg.weights.institutional*Math.min(partialPeriod.ratio!==null?1:.2,partialPeriod.days/10),reason:partialPeriod.ratio!==null?`僅 ${partialPeriod.days} 個有效法人交易日，降低權重；中期資料不足`:'同期成交股數尚缺，僅使用已取得法人方向廣度並降低權重',evidence:partialPeriod.evidence});
 else if(finite(limitedNet)&&limitedVolume>0)factors.push({key:'institutional',score:Math.round(clamp(50+limitedNet/limitedVolume*400)),weight:cfg.weights.institutional/10*availableGroups.length/3,reason:'僅單日部分法人，降低權重；不代表三大法人合計',evidence:availableGroups.map(k=>evidence('institutional',k+' 單日淨買賣',lastInstitution[k],'股',lastInstitution.date,'已取得法人淨買賣／同日成交股數'))});
 if(!factors.some(f=>f.key==='trend'||f.key==='momentum')&&trusted('rawPrice')&&finite(data.daily?.changePct))factors.push({key:'momentum',score:Math.round(clamp(50+data.daily.changePct*5)),weight:cfg.weights.momentum/10,reason:'僅已驗證當日漲跌幅，降低權重；不推論中期趨勢',evidence:[evidence('rawPrice','當日漲跌幅',data.daily.changePct,'%',data.daily.date,'(close − previousClose)/previousClose × 100；僅有效前日參考價')]});
 if(etfFunds.length)factors.push({key:'etf',score:Math.round(50+50*(buys.length-sells.length)/etfFunds.length),weight:cfg.weights.etf,reason:'已驗證完整 ETF pair 的同期加減碼廣度',evidence:etfEvidence});
 const availableRisks=riskRadar.filter(r=>r.score!==null);if(availableRisks.length)factors.push({key:'risk',score:Math.round(100-mean(availableRisks.map(r=>r.score!))!),weight:cfg.weights.risk,reason:'風險越高，對短中期能量扣分越多',evidence:availableRisks.flatMap(r=>r.evidence)});
 const score=factors.length>=cfg.minimumEnergyFactors&&factors.some(f=>['trend','momentum','institutional','etf'].includes(f.key))?average(factors):null,weight=factors.reduce((n,f)=>n+f.weight,0),withWeight=factors.map(f=>({...f,normalizedWeight:weight?f.weight/weight:0}));
 const etfHeadline=narratives.find(n=>n.label==='主動 + 被動 ETF 共振')||narratives.find(n=>n.label.startsWith('ETF 同步')),headlines=etfHeadline&&etfHeadline!==narratives[0]?[narratives[0],etfHeadline]:narratives.slice(0,2);const summary=headlines.map(n=>n.label+(n.direction==='bullish'?'（偏多）':n.direction==='bearish'?'（偏空）':'')).join('，');
 return {version:cfg.version,capitalFlowNarrative:{summary,primary:narratives[0],headlines,narratives,periods,streak,institutionalDate:instDate,etfDate:etf?.currentDate||null},bullBearEnergy:{score,state:energyState(score),bullishFactors:withWeight.filter(f=>f.score>=60),bearishFactors:withWeight.filter(f=>f.score<=40),factors:withWeight,dataCompleteness,completeness},riskRadar,visibleRisks:availableRisks.sort((a,b)=>b.score!-a.score!).slice(0,4),movingAverageRisk:maRisk,diagnostics:{config:cfg,etfUnconfirmedCount:uncertainEtf.length,scoreFormula:'Σ(available score × weight)/Σavailable weights; excluded datasets are not zero',validations,evidence:withWeight.flatMap(f=>f.evidence)}};
}
