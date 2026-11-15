/** Presentation mapping only: no fetching, publication, or scoring formulas. */
import {institutionalPeriods} from './institutional-periods';
import {resolveStockData} from './stock-resolved';
import {decisionOverview,cdpLevels} from './decision-scoring';
import {decisionEngine} from './decision-engine';
import {formatPrice,quoteTick} from './price-format';
import {classifyStock} from './market-themes';
import {PEER_PE_CONFIG} from './peer-pe';
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
export const trustedVisual=(dataset:any)=>dataset?.validation?.valid===true&&!dataset.validation.publicationFailed;
export type VisualStatus='pass'|'watch'|'fail'|'unavailable';
export type AssessmentNode={key:string;label:string;status:VisualStatus;text:string;evidence:string[]};
const status=(scores:number[]):VisualStatus=>!scores.length?'unavailable':scores.every(s=>s>=65)?'pass':scores.every(s=>s<=35)?'fail':'watch';
export function sevenAspectView(input:any,preparedOverview?:ReturnType<typeof decisionOverview>,preparedEngine?:ReturnType<typeof decisionEngine>){
 const data=resolveStockData(input),view=preparedOverview||decisionOverview(data),engine=preparedEngine||decisionEngine(data,view),dims=view.dimensions,rd=data.resolvedDatasets;
 const node=(key:string,label:string,scores:number[],evidence:string[],inverse=false):AssessmentNode=>{const state=status(inverse?scores.map(s=>100-s):scores);return {key,label,status:state,text:state==='unavailable'?'資料不足':inverse?state==='pass'?'低':state==='fail'?'高':'中':state==='pass'?'正向':state==='fail'?'偏弱':'中性',evidence};};
 const fundamental=dims.find(d=>d.key==='fundamentals')!,rev=trustedVisual(rd.revenue)?fundamental.signals.filter(s=>s.label.includes('營收')):[],val=trustedVisual(rd.valuation)?fundamental.signals.filter(s=>!s.label.includes('營收')):[];
 const institutional=trustedVisual(rd.institutional)?dims.find(d=>d.key==='institutional'):null,etf=data.resolvedEtfData.present&&data.resolvedEtfData.value?.validation?.valid===true&&!data.resolvedEtfData.value.validation.publicationFailed?engine.bullBearEnergy.factors.find(f=>f.key==='etf'):null;
 const tech=trustedVisual(rd.history)?dims.filter(d=>['trend','momentum'].includes(d.key)&&d.score!==null):[],risk=dims.find(d=>d.key==='risk'),riskTrusted=risk?.signals.every(s=>trustedVisual(/法人|籌碼/.test(s.label)?rd.institutional:rd.history));
 const classification=classifyStock(data.id,data.datasets.companyProfile?.value||data.company),industry=classification.primarySector,industryKnown=classification.classificationConfidence!=='Low'&&!/待分類/.test(industry);
 const nodes:AssessmentNode[]=[{key:'industry',label:'產業',status:industryKnown?'watch':'unavailable',text:industryKnown?'分類已確認':'資料不足',evidence:industryKnown?[industry,'產業分類不等同景氣方向']:['目前沒有足夠的可驗證產業依據']},node('revenue','營收',rev.map(s=>s.score),rev.map(s=>s.label+'：'+s.value+'%')),node('valuation','估值',val.map(s=>s.score),val.map(s=>s.label+'：'+s.value)),node('institutional','法人',institutional?.score!=null?[institutional.score]:[],institutional?.reasons||[]),node('etf','ETF',etf?[etf.score]:[],etf?[etf.reason]:[]),node('technical','技術',tech.map(d=>d.score!),tech.flatMap(d=>d.reasons)),node('risk','風險',riskTrusted&&risk?.score!=null?[risk.score]:[],risk?.reasons||[],true)];
 for(const n of nodes){const k=n.key==='technical'?'history':n.key==='risk'?'history':n.key==='etf'?'etf':n.key;const d:any=(rd as any)[k],error=input.officialEnrichment?.errors?.find((e:any)=>e.dataset===n.key)?.errorCode;const date=d?.dataDate||d?.value?.dataDate||null,source=d?.source||d?.value?.source||null;if(date)n.evidence.push('資料期別：'+date);if(source)n.evidence.push('來源：'+source);if(n.status==='unavailable')n.evidence.push('缺漏原因：'+(error||d?.errorReason||(n.key==='etf'?'ETF_VERIFIED_HOLDINGS_PAIR_MISSING':'REQUIRED_DATA_OR_HISTORY_MISSING')));if(n.key==='revenue'&&input.datasets?.revenue?.value?.missingMonths?.length)n.evidence.push('缺少 '+input.datasets.revenue.value.missingMonths.length+' 個月份，未補零');}
 const publicationFailed=Object.values(rd).some((d:any)=>d.validation.publicationFailed);return {label:publicationFailed?'部分資料':view.label,total:publicationFailed?null:view.total,nodes};
}
export function institutionalChartRows(input:any,period:number){const data=resolveStockData(input),ds=data.resolvedInstitutionalData;if(!trustedVisual(ds))return {rows:[],partial:true,dataDate:ds.dataDate,totals:null};const days=ds.value.days,latest=ds.dataDate||days.at(-1)?.date,calendar=ds.value.calendarDates||[],window=institutionalPeriods(days,calendar,latest,calendar.length>0).find(p=>p.period===period),used=new Set(calendar.length?window?.expectedDates||[]:days.slice(-period).map((r:any)=>r.date));const rows=days.filter((r:any)=>used.has(r.date)).sort((a:any,b:any)=>a.date.localeCompare(b.date)).map((r:any)=>({date:r.date,foreign:finite(r.foreign)?r.foreign/1000:null,trust:finite(r.trust)?r.trust/1000:null,dealer:finite(r.dealer)?r.dealer/1000:null,total:finite(r.total)?r.total/1000:null}));return {rows,partial:!window?.complete,dataDate:latest,totals:rows.length?Object.fromEntries(['foreign','trust','dealer'].map(k=>{const values=rows.map((r:Record<string,number|null>)=>r[k]).filter(finite);return [k,values.length?values.reduce((a:number,b:number)=>a+b,0):null];})):null,missingDates:window?.expectedDates.filter(d=>!rows.some((r:{date:string})=>r.date===d))||[]};}

export function revenueChartRows(input:any,period:number){const data=resolveStockData(input),ds=data.resolvedRevenueData;if(!trustedVisual(ds))return {rows:[],partial:false,dataDate:ds.dataDate};const rows=ds.value.rows.slice(-period).map((r:any)=>({month:r.month||r.yearMonth,revenue:r.revenue,yoy:finite(r.yoy)?r.yoy:null,mom:finite(r.mom)?r.mom:null}));const contiguous=rows.every((r:any,i:number)=>!i||monthOrdinal(r.month)-monthOrdinal(rows[i-1].month)===1);return {rows,partial:ds.status!=='complete'||rows.length<period||!contiguous,dataDate:ds.dataDate};}
export function monthOrdinal(month:string){return Number(month.slice(0,4))*12+Number(month.slice(5,7));}
export function peerPeRangeView(input:any,comparison:any){
 const data=resolveStockData(input),ds=data.resolvedValuationData,metric=ds.value?.pe,pe=metric?.value,eps=metric?.eps??data.valuation?.eps??data.per?.EPS;
 if(!trustedVisual(ds)||!finite(pe)||pe<=0||eps!=null&&(!finite(eps)||eps<=0)||!(comparison?.status==='complete'&&comparison.sampleCount>=PEER_PE_CONFIG.minimumSamples||comparison?.comparisonScope==='officialIndustry'&&comparison?.status==='partial'&&comparison.sampleCount>0)||![comparison.q1,comparison.q3,comparison.median].every(finite)||comparison.q1<=0||comparison.q1>comparison.median||comparison.median>comparison.q3)return null;
 const max=Math.max(comparison.q3*1.5,pe*1.1),position=(v:number)=>Math.max(0,Math.min(100,v/max*100));
 return {pe,q1:comparison.q1,q3:comparison.q3,median:comparison.median,marker:position(pe),q1Position:position(comparison.q1),q3Position:position(comparison.q3),state:pe<comparison.q1?'低估區':pe>comparison.q3?'偏高區':'合理區',sampleCount:comparison.sampleCount,dataDate:metric.dataDate,peerDate:comparison.dataDate,stale:comparison.stale};
}
export function f1CdpView(input:any){
 const data=resolveStockData(input);if(!trustedVisual(data.resolvedPriceSeries)||!trustedVisual(data.resolvedQuoteData))return null;
 const bar=data.bars.at(-1),levels=cdpLevels(bar),current=data.daily?.close??data.quote?.price;if(!levels||!finite(current)||current<=0)return null;
 const keys=['AL','NL','CDP','NH','AH'] as const,names=['起跑','升溫','關鍵','續強','過熱'],span=levels.AH-levels.AL,position=(n:number)=>span>0?Math.max(0,Math.min(100,(n-levels.AL)/span*100)):50;
 const checkpoints=keys.map((key,i)=>({key,name:names[i],price:levels[key],position:position(levels[key]),state:Math.abs(current-levels[key])<quoteTick(current,String(data.id))/2?'碰到':current>levels[key]?'已越過':'待觀察'}));
 const touched=checkpoints.find(p=>p.state==='碰到');let sentence:string;
 if(touched)sentence=`目前碰到 ${touched.key} ${formatPrice(touched.price,data.id)}，觀察是否站穩。`;
 else if(current<levels.AL)sentence='目前跌破 AL，觀察是否收復起跑關卡。';
 else if(current<levels.NL)sentence=`目前跌破 NL，短線進入弱勢觀察區；觀察收復 NL ${formatPrice(levels.NL,data.id)}。`;
 else if(current>levels.AH)sentence='目前突破 AH，觀察能否站穩，並留意過熱風險。';
 else{const next=checkpoints.find(p=>p.price>current)!,prior=checkpoints[checkpoints.indexOf(next)-1];sentence=`目前位於 ${prior.key}～${next.key} 區間，下一關觀察${next.key==='CDP'?'收復':'突破'} ${next.key} ${formatPrice(next.price,data.id)}。`;}
 return {checkpoints,current,marker:position(current),sentence,baseDate:bar.date,priceDate:data.daily?.date||data.quote?.tradeDate||bar.date,flat:span===0};
}
