import {institutionalPeriods} from './institutional-periods';
import {formatPrice} from './price-format';
import {analyze,type Bar} from './analysis';
import type {DatasetKind,Validation} from './dataset-validation';
import {resolveStockData} from './stock-resolved';
import {revenueSeries} from './revenue-series';

export const SCORE_VERSION='decision-v1';
export const SCORE_WEIGHTS={trend:25,institutional:25,momentum:20,fundamentals:20,risk:10} as const;
type Key=keyof typeof SCORE_WEIGHTS;
export const DIMENSION_LABELS={trend:'趨勢',institutional:'籌碼',momentum:'動能',fundamentals:'基本面',risk:'風險'};
type Signal={label:string;score:number;weight:number;value:number;formula:string};
export type Dimension={key:Key;label:string;score:number|null;reasons:string[];signals:Signal[];coverage:number};
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const clamp=(n:number)=>Math.max(0,Math.min(100,n));
const scaled=(n:number,scale:number)=>clamp(50+n*scale);
const round=(n:number)=>Math.round(n*100)/100;
export const scoreLabel=(score:number)=>score>=80?'強勢':score>=65?'偏多':score>=50?'中性':score>=35?'偏弱':'弱勢';
function dimension(key:Key,signals:Signal[],expectedWeight:number):Dimension{
 const sum=signals.reduce((n,s)=>n+s.weight,0);
 return {key,label:DIMENSION_LABELS[key],score:sum?Math.round(signals.reduce((n,s)=>n+s.score*s.weight,0)/sum):null,coverage:sum/expectedWeight,reasons:signals.map(s=>`${s.label}：${round(s.value)}${s.formula.includes('%')?'%':''} · ${key==='risk'?(s.score>=65?'風險較高':s.score<=35?'風險較低':'風險中等'):(s.score>=65?'加分':s.score<=35?'扣分':'中性')}`),signals};
}
const signal=(label:string,value:number,score:number,weight:number,formula:string):Signal=>({label,value:round(value),score:clamp(score),weight,formula});
export function cdpLevels(bar:any){if(!bar||![bar.high,bar.low,bar.close].every(finite))return null;const cdp=(bar.high+bar.low+2*bar.close)/4,range=bar.high-bar.low;return {AH:cdp+range,NH:2*cdp-bar.low,CDP:cdp,NL:2*cdp-bar.high,AL:cdp-range};}
export function observationScenarios(bars:any[],institutional:any[]=[]){
 if(!bars.length)return ['多方','震盪','轉弱'].map((name,i)=>({key:['bull','range','weak'][i],name,condition:'等待有效行情資料，再觀察價位與量能。'}));
 const a=analyze(bars,'observation'),last=bars.at(-1),cdp=cdpLevels(last)!,ma=a.m20.at(-1),price=(n:number)=>formatPrice(n);
 const above=[cdp.NH,a.resistance,cdp.AH].filter(n=>n>last.close).sort((x,y)=>x-y),below=[cdp.NL,a.support,...(finite(ma)?[ma]:[]),cdp.AL].filter(n=>n<last.close).sort((x,y)=>y-x);
 const entry=above[0]??cdp.NH,next=above.find(n=>n>entry)??cdp.AH,support=below[0]??cdp.NL,lower=below.find(n=>n<support)??cdp.AL;
 const volume=bars.length>=21?'，且成交量高於前 20 日平均':'，並觀察量能變化';
 const net=institutional.at(-1)?.total,flow=finite(net)?net>0?'；觀察法人是否續買':'；觀察法人是否轉為買超':'；觀察法人資料更新';
 return [{key:'bull',name:'多方劇本',condition:`收盤站穩 ${price(entry)}${volume} → 觀察 ${price(next)} 壓力${flow}。`},{key:'range',name:'震盪劇本',condition:`${price(cdp.NL)}–${price(cdp.NH)} 區間整理 → 觀察是否收復 ${price(cdp.CDP)}，以及量能與法人方向。`},{key:'weak',name:'轉弱劇本',condition:`收盤跌破 ${price(support)} → 觀察 ${price(lower)} 下一支撐${finite(ma)?`，以及 MA20 ${price(ma)}`:''}。`}];
}
export function weightedTotal(dimensions:Pick<Dimension,'key'|'score'>[]){const available=dimensions.filter(d=>finite(d.score)),weight=available.reduce((n,d)=>n+SCORE_WEIGHTS[d.key],0);return available.length>=3&&weight?Math.round(available.reduce((n,d)=>n+(d.key==='risk'?100-d.score!:d.score!)*SCORE_WEIGHTS[d.key],0)/weight):null;}
const completenessLabels:{key:DatasetKind|'history';label:string;weight:number}[]=[{key:'rawPrice',label:'行情資料',weight:20},{key:'history',label:'K 線歷史',weight:15},{key:'adjustedPrice',label:'還原 K',weight:15},{key:'institutional',label:'法人資料',weight:15},{key:'revenue',label:'營收資料',weight:15},{key:'valuation',label:'估值資料',weight:10},{key:'news',label:'新聞資料',weight:10}];
export function decisionOverview(data:any,newsOverride?:any){
 data=resolveStockData(data,newsOverride?{news:newsOverride}:{});
 const ds=data.datasets,rd=data.resolvedDatasets,values:any=Object.fromEntries(Object.entries(rd).map(([key,d]:any)=>[key,d.value]));
 const validations:Record<string,Validation>=Object.fromEntries(Object.entries(rd).map(([key,d]:any)=>[key,d.validation]));
 validations.rawPrice=ds.rawPrice.validation;
 const bars:Bar[]=validations.rawPrice.valid&&Array.isArray(data.bars)?data.bars:[];
 const completeness=completenessLabels.map(({key,label,weight})=>({key,label,weight,ratio:rd[key].ratio,status:rd[key].status,validation:rd[key].validation}));
 const confidence=Math.round(completeness.reduce((n,c)=>n+c.weight*c.ratio,0));
 const a=bars.length?analyze(bars,String(data.id)):null,last=bars.at(-1);
 const trend:Signal[]=[],momentum:Signal[]=[],chip:Signal[]=[],fund:Signal[]=[],risk:Signal[]=[];
 if(a&&last){
  const close=last.close;
  const ma=[a.m5.at(-1),a.m10.at(-1),a.m20.at(-1),a.m60.at(-1)];
  if(ma.every(finite)){const bullish=ma.slice(0,3).filter((n,i)=>n!>ma[i+1]!).length;trend.push(signal('均線多頭排列',bullish,100*bullish/3,1,'MA5>MA10>MA20>MA60；每組符合得 100/3'));}
  if(finite(ma[2]))trend.push(signal('收盤相對 MA20',(close/ma[2]-1)*100,scaled((close/ma[2]-1)*100,5),1,'clamp(50 + (close/MA20−1)% × 5)'));
  if(bars.length>=21){const ret=(close/bars[bars.length-21].close-1)*100;trend.push(signal('20 日價格變化',ret,scaled(ret,3),1,'clamp(50 + 20 日價格變化% × 3)'));momentum.push(signal('20 日動能',ret,scaled(ret,3),1,'clamp(50 + 20 日價格變化% × 3)'));risk.push(signal('短期急漲',ret,Math.max(0,ret)*4,1,'clamp(max(0,20 日漲幅%) × 4)'));}
  if(a.resistance>a.support)trend.push(signal('支撐壓力區間位置',(close-a.support)/(a.resistance-a.support)*100,(close-a.support)/(a.resistance-a.support)*100,1,'(close−20 日支撐)/(20 日壓力−支撐) × 100'));
  if(bars.length>=9){const kd=a.kd.at(-1)!;momentum.push(signal('KD 動能',kd.k-kd.d,scaled(kd.k-kd.d,2),1,'clamp(50 + (K−D) × 2)'));}
  if(bars.length>=35)momentum.push(signal('MACD 柱狀動能',a.hist.at(-1)!/close*100,scaled(a.hist.at(-1)!/close*100,20),1,'clamp(50 + MACD hist/close% × 20)'));
  if(bars.length>=21){const avg=bars.slice(-21,-1).reduce((n,b)=>n+b.volume,0)/20;if(avg>0){const ratio=last.volume/avg,direction=Math.sign(close-bars[bars.length-2].close);momentum.push(signal('量價配合',(ratio-1)*direction,scaled((ratio-1)*direction,25),1,'clamp(50 + (量比−1) × 價格方向 × 25)'));risk.push(signal('成交量急增',ratio,Math.max(0,ratio-1.5)*40,1,'clamp(max(0,量比−1.5) × 40)'));}
   const returns=bars.slice(-20).map((b,i)=>(b.close/bars[bars.length-21+i].close-1)*100),mean=returns.reduce((n,r)=>n+r,0)/20,std=Math.sqrt(returns.reduce((n,r)=>n+(r-mean)**2,0)/20);risk.push(signal('20 日波動度',std,std*20,1,'clamp(20 日每日報酬率% population std × 20)'));}
  if(a.resistance>0&&a.resistance>=close){const distance=(a.resistance/close-1)*100;risk.push(signal('前方壓力距離',distance,100-distance*25,1,'clamp(100 − 壓力距離% × 25)'));}
 }
 const days=validations.institutional.valid?(values.institutional.days||values.institutional.canonicalDays||[]):[];
 const windows=institutionalPeriods(days,values.institutional?.calendarDates||[],days.at(-1)?.date||'',values.institutional?.calendarVerified!==false&&!!values.institutional?.calendarDates?.length),verifiedWindow=(n:number)=>windows.find(w=>w.period===n)?.complete===true;
 const dateVolume=new Map(bars.map((b:any)=>[b.date,b.volume]));
 for(const period of [5,10,20]){if(!verifiedWindow(period))continue;const window=days.slice(-period);if(window.length!==period||!window.every((d:any)=>finite(d.total)))continue;const volume=window.reduce((n:number,d:any)=>n+Number(dateVolume.get(d.date)||0),0);if(volume<=0||window.some((d:any)=>!dateVolume.has(d.date)))continue;const ratio=window.reduce((n:number,d:any)=>n+d.total,0)/volume*100;chip.push(signal(`${period} 日法人淨買占成交量`,ratio,scaled(ratio,4),1,'clamp(50 + 最近 N 有效交易日法人淨買/同期原始成交股數% × 4)'));}
 const five=days.slice(-5);if(verifiedWindow(5)&&five.length===5&&five.every((d:any)=>dateVolume.has(d.date))){const volume=five.reduce((n:number,d:any)=>n+Number(dateVolume.get(d.date)),0);if(volume>0)for(const [key,label]of[['foreign','外資'],['trust','投信'],['dealer','自營商']])if(five.every((d:any)=>finite(d[key]))){const ratio=five.reduce((n:number,d:any)=>n+d[key],0)/volume*100;chip.push(signal(`${label}近 5 日買賣方向`,ratio,scaled(ratio,4),1,'clamp(50 + 最近 5 日該法人淨買/同期原始成交股數% × 4)'));}}
 // A shorter sample still supports direction when the longer
 // volume-normalized windows cannot be evaluated.
 if(!chip.length){
  for(const period of [1,3]){
   const window=windows.find(w=>w.period===period);
   if(!window||window.availableDays!==period||window.endDate!==days.at(-1)?.date||!finite(window.partialTotal))continue;
   const net=window.partialTotal,scope=window.complete?period+' 日':period+' 筆有效日';
   chip.push(signal(scope+'法人合計（張）',net/1000,50+20*Math.sign(net),period===3?1.5:.5,
    '以實際淨股數判斷方向：買超 70、中性 50、賣超 30；3 日優先於 1 日'));
  }
 }
 if(last&&verifiedWindow(5)&&days.length>=5&&bars.length>=6){const window=days.slice(-5),net=window.every((d:any)=>finite(d.total))?window.reduce((n:number,d:any)=>n+d.total,0):null;if(net!==null){const rise=last.close>bars[bars.length-6].close;risk.push(signal('價格與法人方向',net,rise&&net<0?100:0,1,'近 5 日價格上漲且法人淨賣 → 100，否則 0'));}}
 const rows=validations.revenue.valid?revenueSeries(values.revenue.rows):[],latest=rows.at(-1);
 if(latest){if(finite(latest.yoy))fund.push(signal('營收年增',latest.yoy,scaled(latest.yoy,1),1,'clamp(50 + 同比營收年增%)'));if(finite(latest.mom))fund.push(signal('營收月增',latest.mom,scaled(latest.mom,2),1,'clamp(50 + 同比營收月增% × 2)'));
  for(const period of [3,6]){const window=rows.slice(-period),consecutive=window.length===period&&window.slice(1).every((r,i)=>{const [y,m]=window[i].month.split('-').map(Number);return r.month===new Date(Date.UTC(y,m,1)).toISOString().slice(0,7)});if(consecutive&&window[0].revenue>0){const growth=(window.at(-1)!.revenue/window[0].revenue-1)*100;fund.push(signal(`${period} 月營收趨勢`,growth,scaled(growth,2),1,'clamp(50 + 最近 N 個连续月份末月/首月營收變化% × 2)'));}}}
 if(validations.valuation.valid)for(const [key,label,formula,fn] of [['pe','本益比','clamp(100 − max(0,PE−10) × 2)',(n:number)=>100-Math.max(0,n-10)*2],['pb','股價淨值比','clamp(100 − max(0,PB−1) × 20)',(n:number)=>100-Math.max(0,n-1)*20],['yield','殖利率','clamp(殖利率% × 20)',(n:number)=>n*20]] as const){const n=values.valuation[key]?.value;const eps=values.valuation.pe?.eps??data.valuation?.eps??data.per?.EPS;if(finite(n)&&!(key==='pe'&&eps!=null&&(!finite(eps)||eps<=0)))fund.push(signal(label,n,fn(n),1,formula));}
 const dimensions=[dimension('trend',trend,4),dimension('institutional',chip,6),dimension('momentum',momentum,4),dimension('fundamentals',fund,7),dimension('risk',risk,5)];
 const total=weightedTotal(dimensions);
 const coverage=dimensions.reduce((n,d)=>n+SCORE_WEIGHTS[d.key]*d.coverage,0)/100;
 const finalConfidence=Math.min(confidence,Math.round(coverage*100));
 const summary=[dimensions[0].score!==null?`趨勢${scoreLabel(dimensions[0].score)}`:null,dimensions[1].score!==null?`籌碼${scoreLabel(dimensions[1].score)}`:null,dimensions[4].score!==null&&dimensions[4].score>=65?'須留意波動與前方壓力':null].filter(Boolean).join('、')||'資料陸續更新中，先觀察已確認的行情。';
 return {version:SCORE_VERSION,total,label:total===null?'資料待補':scoreLabel(total),confidence:finalConfidence,dataCompleteness:confidence,dimensions,completeness,summary,scenarios:observationScenarios(bars,days),diagnostics:{weights:SCORE_WEIGHTS,totalFormula:'Σ(available dimension score × weight)/Σavailable weights; risk contribution=100−risk',confidenceFormula:'min(weighted validated completeness, weighted observed signal coverage)',cdpFormula:'CDP=(H+L+2C)/4; AH=CDP+(H−L); NH=2CDP−L; NL=2CDP−H; AL=CDP−(H−L)',cdp:cdpLevels(last),validations}};
}
