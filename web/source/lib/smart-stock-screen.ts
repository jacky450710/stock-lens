import {screenMaCross,type ScreenMaCross} from './screen-ma-cross';
import type {TdccScreenSummary} from './tdcc-screen-summary';
import {strengthPosition,type MarketBenchmark} from './market-strength';
import {cashFlowPeriodLabel,cashFountainName,threeRatesStrategyName,financialComparisonLabel,type CashFlowSummary,type FinancialScreenMetric} from './financial-report';
import {analyze} from './analysis';
import {observedStreak} from './institutional-screener';
import type {TodayStock,TodaySnapshot} from './today-dashboard-model';
import {stockPriceLimit} from './stock-price-limit';
export type ScreenMetric={symbol:string;market:'TWSE'|'TPEx';date?:string;maCross?:ScreenMaCross;changePercent?:number|null;open?:number|null;high?:number|null;low?:number|null;close?:number|null;volume?:number|null;availablePriceDays?:number;ma5Days?:number;ma10Days?:number;ma20Days?:number;volumeDays5?:number;volumeDays20?:number;historyPartial?:boolean;ma5?:number|null;ma10?:number|null;ma20?:number|null;volumeRatio5?:number|null;volumeRatio20?:number|null;high20?:number|null;breakout20?:boolean;pe?:number|null;pb?:number|null;yield?:number|null;yoy?:number|null;mom?:number|null;monthlyAverage?:number|null;monthlyAverageDate?:string;revenueGrowthMonths?:number|null;revenueGrowing?:boolean|null;revenueHigh12?:boolean|null;revenueMonth?:string;revenue?:number|null;valuationDate?:string;cashFlow?:CashFlowSummary;financial?:FinancialScreenMetric;errors?:string[];technicalVersion?:string;r2Technical?:boolean;historyFrom?:string;volumeAverage5?:number|null;volumeAverage20?:number|null;kdK?:number|null;kdD?:number|null;kdPrevK?:number|null;kdPrevD?:number|null;kdHigh3?:boolean|null;dif?:number|null;dem?:number|null;osc?:number|null;previousOsc?:number|null;rsi6?:number|null;rsi12?:number|null;burgerName?:string;burger?:boolean;burgerDate?:string;burgerValues?:string;burgerScanDate?:string;burgerVersion?:string;burgerState?:'match'|'no-match'|'unavailable';burgerReason?:string};
export const smartConditions=[
 ['foreignBuy','外資連買 ≥ 3日','籌碼'],['foreignSell','外資連賣 ≥ 3日','籌碼'],['trustBuy','投信連買 ≥ 3日','籌碼'],['trustSell','投信連賣 ≥ 3日','籌碼'],['totalBuy','三大法人連買 ≥ 3日','籌碼'],['totalSell','三大法人連賣 ≥ 3日','籌碼'],['together','外資投信同買','籌碼'],['trustTurn','投信剛轉買（首日買超）','籌碼'],['unusual','法人異常大買','籌碼'],['participation','法人買超佔成交量 > 10%','籌碼'],['tdccDistribution','大戶增・散戶減（週集保）','籌碼'],
 ['ma5','站上 5 日線','技術'],['ma10','站上 10 日線','技術'],['ma20','站上月線 (20MA)','技術'],['maCross20','今日剛站上 5/10/20 日線','技術'],['maCross60','今日剛站上 5/10/20/60 日線','技術'],['aligned','均線多頭排列 (5MA > 10MA > 20MA)','技術'],['tangled','均線糾結 (< 3%)','技術'],['volume','成交量大增 > 1.5倍','技術'],['bigRed','爆量長紅','技術'],['red','今日紅K棒（收盤 > 開盤）','技術'],['strong','強勢大漲 (> +4%)','技術'],['limit','今日漲停','技術'],['high20','突破近 20 日新高','技術'],
 ['kdCross','KD 黃金交叉','技術'],['kdLow','KD 低檔金叉','技術'],['kdHigh','KD 高檔鈍化','技術'],['macdTurn','MACD 柱狀綠翻紅','技術'],['macdBull','MACD 零軸上多頭','技術'],['rsiBull','RSI 強勢多頭','技術'],['burger','🍔 雙層漢堡','獨家戰法'],
 ['yoy','月營收 YoY > 20%','基本'],['yoy50','月營收 YoY > 50%','基本'],['growing','營收連續月增','基本'],['revenueHigh','營收創近 12 個月新高','基本'],['pe','低本益比 PE < 15','基本'],['pb','低股價淨值比 PB < 1.5','基本'],['yield','高殖利率 > 4%','基本'],['threeRatesUp',threeRatesStrategyName,'獨家戰法'],['relativeStrength','🚀 脫離引力','獨家戰法'],['cashFountain',cashFountainName,'獨家戰法']
] as const;
export type Condition=typeof smartConditions[number][0];
const numeric=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v),avg=(a:number[])=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
export function technicalScreenMetrics(symbol:string,market:ScreenMetric['market'],input:any[],quote?:{date?:string;close?:number|null;shares?:number|null}):ScreenMetric{const bars=[...new Map((Array.isArray(input)?input:[]).filter(b=>typeof b?.date==='string'&&numeric(b.close)&&b.close>0).map(b=>[b.date,b])).values()].sort((a,b)=>a.date.localeCompare(b.date));const maCross=screenMaCross(bars);if(quote?.date&&numeric(quote.close)&&!bars.some(b=>b.date===quote.date))bars.push({date:quote.date,close:quote.close,volume:quote.shares});bars.sort((a,b)=>a.date.localeCompare(b.date));const last=bars.at(-1),previous=bars.slice(0,-1),ma=(n:number)=>bars.length>=n?avg(bars.slice(-n).map(b=>b.close)):null,vr=(n:number)=>{const sample=previous.slice(-n);if(sample.length<n||!numeric(last?.volume)||sample.some(b=>!numeric(b.volume)||b.volume<=0))return null;const mean=avg(sample.map(b=>b.volume));return mean&&mean>0?last.volume/mean:null;},prior20=previous.length>=20?avg(previous.slice(-20).map(b=>b.close)):null,m20=ma(20);let indicators:Partial<ScreenMetric>={};if(bars.length>=10&&bars.every(b=>['open','high','low','close','volume'].every(k=>numeric(b[k])))){const a=analyze(bars),n=bars.length-1;indicators={kdK:a.kd[n].k,kdD:a.kd[n].d,kdPrevK:a.kd[n-1].k,kdPrevD:a.kd[n-1].d,kdHigh3:bars.length>=11?a.kd.slice(-3).every(v=>v.k>80):null,rsi6:a.rsi6[n],rsi12:a.rsi12[n],...(bars.length>=35?{dif:a.dif[n],dem:a.dea[n],osc:a.hist[n],previousOsc:a.hist[n-1]}:{})};}return {symbol,market,...indicators,date:last?.date,maCross:maCross?.date===last?.date?maCross:undefined,availablePriceDays:bars.length,ma5Days:Math.min(5,bars.length),ma10Days:Math.min(10,bars.length),ma20Days:Math.min(20,bars.length),volumeDays5:Math.min(5,previous.length),volumeDays20:Math.min(20,previous.length),historyPartial:bars.length<21,open:last?.open??null,high:last?.high??null,low:last?.low??null,close:last?.close??null,volume:last?.volume??null,high20:previous.length>=20&&previous.slice(-20).every(b=>numeric(b.high))?Math.max(...previous.slice(-20).map(b=>b.high)):null,ma5:ma(5),ma10:ma(10),ma20:m20,volumeRatio5:vr(5),volumeRatio20:vr(20),breakout20:!!(m20&&prior20&&last?.close>m20&&previous.at(-1)?.close<=prior20&&(vr(5)??0)>1.5)};}
export function stockSignals(data:any){const history=[data?.resolvedInstitutionalData?.value?.days,data?.datasets?.institutional?.value?.days,data?.institutionalHistory].find(Array.isArray)??[],days=history.filter((row:any)=>typeof row?.date==='string').sort((a:any,b:any)=>a.date.localeCompare(b.date)),calendar=[data?.resolvedInstitutionalData?.value?.calendarDates,data?.datasets?.institutional?.value?.calendarDates,data?.institutionalCalendar].find(Array.isArray)??[],last=days.at(-1),prior=days.slice(-21,-1).map((d:any)=>d.total).filter(numeric),mean=avg(prior.map(Math.abs)),labels:{text:string;tone:'buy'|'sell'|'neutral';date:string}[]=[];
 if(last&&prior.length>=4&&mean!==null&&Math.abs(last.total)>mean*1.5&&last.total!==0)labels.push({text:last.total>0?'🔴 法人異常大買':'🟢 法人異常大賣',tone:last.total>0?'buy':'sell',date:last.date});for(const [key,label] of [['trust','🔥 投信'],['foreign','🌊 外資']] as const){const n=observedStreak(days,key,calendar).days;if(n>=3)labels.push({text:`${label}連買 ${n} 日`,tone:'buy',date:last.date});}
 const t=technicalScreenMetrics(data?.id||'',data?.market==='上櫃'?'TPEx':'TWSE',data?.bars||[]),ratio=t.volumeRatio20??t.volumeRatio5;if(data?.quote?.date&&t.date!==data.quote.date)return labels;if(ratio!==null&&ratio!==undefined){if(ratio>1.5)labels.push({text:`⚡ 成交量暴增 (${ratio.toFixed(1)}倍)`,tone:'buy',date:t.date||''});else if(ratio<.5)labels.push({text:'❄️ 成交量明顯萎縮',tone:'neutral',date:t.date||''});}if(t.breakout20)labels.push({text:'📈 帶量突破月線',tone:'buy',date:t.date||''});return labels;}
export function screenSymbol(value: unknown) {
 return String(value ?? '').trim().replace(/\.(?:TWO|TW)$/i,'');
}

export function normalizeDailyScreenRecords(input: unknown): Record<string,ScreenMetric> {
 const records: Record<string,ScreenMetric> = {};
 if (!input || typeof input!=='object') return records;
 for (const [key,value] of Object.entries(input)) {
  if (!value || typeof value!=='object') continue;
  const row=value as ScreenMetric, parts=key.split(':'), rawSymbol=row.symbol??parts.at(-1);
  const symbol=screenSymbol(rawSymbol);
  const marketByName:Record<string,ScreenMetric['market']>={TWSE:'TWSE',TPEx:'TPEx','上市':'TWSE','上櫃':'TPEx'};
  const market=marketByName[row.market??(parts.length===2?parts[0]:'')]??
   (/\.TWO$/i.test(String(rawSymbol))?'TPEx':/\.TW$/i.test(String(rawSymbol))?'TWSE':undefined);
  if (!market || !/^[1-9]\d{3,5}$/.test(symbol) || !/^\d{4}-\d{2}-\d{2}$/.test(row.date??'')) continue;
  const normalized={...row,market,symbol,r2Technical:true};
  const id=market+':'+symbol;
  if (!records[id] || row.date!>=records[id].date!) records[id]=mergeScreenMetric(records[id],normalized);
 }
 return records;
}

function stockStrengthPosition(metric:ScreenMetric|undefined,quote?:{date:string;close?:number|null}){
 if(!metric?.date||!quote?.date||metric.date!==quote.date||!([5,10,20] as const).every(n=>(metric[`ma${n}Days`]??metric.availablePriceDays??n)>=n))return null;
 return strengthPosition({...metric,close:quote.close});
}

export function relativeStrengthDates(records:Record<string,ScreenMetric>,target:string,calendar:string[],quotes:TodaySnapshot['quotes']){
 const quotesByStock=new Map((Array.isArray(quotes)?quotes:[]).filter(quote=>quote?.symbol).map(quote=>[quote.market+':'+quote.symbol,quote]));
 const available=new Set<string>();
 for(const [key,metric] of Object.entries(records??{})){
  if(metric?.date&&metric.date<=target&&stockStrengthPosition(metric,quotesByStock.get(key)))available.add(metric.date);
 }
 // Retain the preceding session while either market publication is catching up.
 const sessions=[...new Set([...(Array.isArray(calendar)?calendar:[]),target,...available])].filter(date=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&date<=target).sort().slice(-2);
 return sessions.reverse().filter(date=>available.has(date));
}

export function smartStockFacts(snapshot:TodaySnapshot|null,stocks:TodayStock[],metrics:Record<string,ScreenMetric>,conditions:Condition[],benchmark:MarketBenchmark|null=null,strengthMetrics=metrics,tdcc:TdccScreenSummary|null=null){
 const index=benchmark&&conditions.includes('relativeStrength')?strengthPosition(benchmark):null;
 const compareMa=conditions.includes('maCross20')||conditions.includes('maCross60');
 const quotes=new Map((Array.isArray(snapshot?.quotes)?snapshot.quotes:[]).filter(q=>q?.symbol).map(q=>[q.market+':'+screenSymbol(q.symbol),q]));
 return stocks.filter(s=>s?.symbol).map(s=>{const days=[...new Map((Array.isArray(s.days)?s.days:[]).filter(d=>typeof d?.date==='string').map(d=>[d.date,d])).values()].sort((a,b)=>a.date.localeCompare(b.date)),last=days.at(-1),previousDay=days.at(-2),q=quotes.get(s.market+':'+screenSymbol(s.symbol))||s.quote,m=metrics[s.market+':'+screenSymbol(s.symbol)],calendar=snapshot?.calendarByMarket?.[s.market]??(snapshot?.calendar??[]),fs=observedStreak(days,'foreign',calendar).days,ts=observedStreak(days,'trust',calendar).days;
 let totalStreak=0;const direction=Math.sign(last?.total||0),expected=calendar.filter(d=>d<=(last?.date||''));for(const d of [...days].reverse()){if(!direction||Math.sign(d.total)!==direction||totalStreak&&expected.at(-1-totalStreak)!==d.date)break;totalStreak++;}totalStreak=last?.date===calendar.at(-1)?totalStreak*direction:0;
 const previous=days.slice(-21,-1),mean=avg(previous.map(d=>Math.abs(d.total))),sameDate=!!q?.date&&m?.date===q.date;
 const technicalReady=sameDate&&numeric(q?.close)&&q.close>0;
 const technicalClose=q?.close,price=q?.close??m?.close??null,pct=q?.pct??(technicalReady?m?.changePercent:null)??null;
 const open=(q&&'open' in q?q.open:null)??(sameDate?m?.open:null),volume=q?.shares??null;
 const windows=technicalReady?([5,20] as const).flatMap(n=>{
  const value=m?.[`volumeRatio${n}`],count=m?.[`volumeDays${n}`]??0;
  return numeric(value)&&value>=0&&count>=n?[{value,n}]:[];
 }).sort((a,b)=>b.value-a.value):[];
 const ratio=windows[0]?.value,ratioDays=windows[0]?.n;
 const truth:Partial<Record<Condition,boolean>>={};
 const cross=m?.maCross;
 if(compareMa&&technicalReady&&q?.date&&cross?.date===q.date&&cross.close===technicalClose&&cross.previousDate<q.date){
  const verifiedPrior='previousTradeDate' in q&&typeof q.previousTradeDate==='string'?q.previousTradeDate:undefined;
  const previousSession=verifiedPrior??(calendar.includes(q.date)?calendar.filter(date=>date<q.date).at(-1):undefined);
  if(!previousSession||previousSession===cross.previousDate){
   if(cross.samples>=21&&typeof cross.three==='boolean')truth.maCross20=cross.three;
   if(cross.samples>=61&&typeof cross.four==='boolean')truth.maCross60=cross.four;
  }
 }
 const tdccDeltas=tdcc?.records[screenSymbol(s.symbol)];
 if(tdccDeltas)truth.tdccDistribution=tdccDeltas[0]>0&&tdccDeltas[1]<0;
 const recent=days.slice(-3);
 const current=last&&last.date===(calendar.at(-1)??snapshot?.date);
 if(current){
  for(const [key,streak] of [['foreign',fs],['trust',ts],['total',totalStreak]] as const){
   if(recent.length===3&&recent.every((d,i)=>d.date===expected.at(i-3)&&numeric(d[key]))){
    truth[`${key}Buy`]=streak>=3;
    truth[`${key}Sell`]=streak<=-3;
   }
  }
  if(numeric(last.foreign)&&numeric(last.trust))truth.together=last.foreign>0&&last.trust>0;
  if(numeric(last.total)&&previous.length>=4&&previous.every(d=>numeric(d.total))&&numeric(mean))truth.unusual=last.total>mean*1.5;
  if(numeric(last.trust)&&numeric(previousDay?.trust)&&expected.at(-2)===previousDay.date)truth.trustTurn=last.trust>0&&previousDay.trust<=0;
  if(numeric(last.total)&&last.date===q?.date&&numeric(volume)&&volume>0)truth.participation=last.total/volume>.1;
 }
 for(const key of ['ma5','ma10','ma20'] as const)if(technicalReady&&numeric(m?.[key])&&numeric(technicalClose)&&(m?.[key==='ma5'?'ma5Days':key==='ma10'?'ma10Days':'ma20Days']??m?.availablePriceDays??0)>=Number(key.slice(2)))truth[key]=technicalClose>m![key]!;
 if(technicalReady&&(m?.ma20Days??m?.availablePriceDays??0)>=20&&numeric(m?.ma5)&&numeric(m?.ma10)&&numeric(m?.ma20)){truth.aligned=m!.ma5!>m!.ma10!&&m!.ma10!>m!.ma20!;truth.tangled=(Math.max(m!.ma5!,m!.ma10!,m!.ma20!))<Math.min(m!.ma5!,m!.ma10!,m!.ma20!)*1.03;}
 if(numeric(ratio))truth.volume=ratio>1.5;
 if(technicalReady&&numeric(technicalClose)&&numeric(open)&&open>0)truth.red=technicalClose>open;
 if(technicalReady&&numeric(pct)){
  truth.strong=pct>4;
  truth.limit=stockPriceLimit({symbol:s.symbol,close:technicalClose,pct,high:q&&'high'in q?q.high:undefined,
   previousClose:q&&'previousClose'in q?q.previousClose:undefined,hasTrade:volume===null?undefined:volume>0})==='up';
 }
 if(technicalReady&&numeric(technicalClose)&&truth.volume!==undefined&&numeric(open)&&open>0)truth.bigRed=truth.volume&&technicalClose>open*1.03;
 if(technicalReady&&numeric(m?.high20)&&numeric(technicalClose))truth.high20=technicalClose>m.high20;
 if(technicalReady){
  if(numeric(m?.kdK)&&numeric(m?.kdD)&&numeric(m?.kdPrevK)&&numeric(m?.kdPrevD)){
   truth.kdCross=m.kdK>m.kdD&&m.kdPrevK<=m.kdPrevD;
   truth.kdLow=truth.kdCross&&m.kdK<40;
  }
  if(typeof m?.kdHigh3==='boolean'&&numeric(m.kdK)&&numeric(m.kdD))truth.kdHigh=m.kdHigh3;
  if(numeric(m?.osc)&&numeric(m?.previousOsc))truth.macdTurn=m.osc>0&&m.previousOsc<=0;
  if(numeric(m?.dif)&&numeric(m?.dem)&&numeric(m?.osc))truth.macdBull=m.dif>0&&m.dem>0&&m.osc>0;
  if(numeric(m?.rsi6)&&numeric(m?.rsi12))truth.rsiBull=m.rsi6>m.rsi12&&m.rsi6>60;
 }
 if(typeof m?.burger==='boolean'&&!!q?.date&&m.burgerDate===q.date&&m.burgerState!=='unavailable')truth.burger=m.burger;
 if(m?.valuationDate&&q?.date&&m.valuationDate===q.date){if(numeric(m?.pe))truth.pe=m.pe>0&&m.pe<15;if(numeric(m?.pb))truth.pb=m.pb>0&&m.pb<1.5;if(numeric(m?.yield))truth.yield=m.yield>4;}
 if(m?.revenueMonth&&/^\d{4}-(0[1-9]|1[0-2])$/.test(m.revenueMonth)){if(numeric(m?.yoy)){truth.yoy=m.yoy>20;truth.yoy50=m.yoy>50;}if(typeof m?.revenueGrowing==='boolean')truth.growing=m.revenueGrowing;if(typeof m?.revenueHigh12==='boolean')truth.revenueHigh=m.revenueHigh12;}
 const financial=m?.financial;
 let financialTag='';
 if((financial?.comparison==='qoq'||financial?.comparison==='yoy')&&typeof financial.threeRatesUp==='boolean'){
  const changes=financial.changes;
  if(numeric(changes?.gross)&&numeric(changes.operating)&&numeric(changes.net)){
   truth.threeRatesUp=financial.threeRatesUp;
   financialTag=financialComparisonLabel(financial)+' '+[changes.gross,changes.operating,changes.net]
    .map(value=>'+'+value.toFixed(2)).join('／')+' 個百分點';
  }
 }
 const cash=m?.cashFlow;
 if(typeof cash?.cashFountain==='boolean')truth.cashFountain=cash.cashFountain;
 const cashTag=()=>{
  const history=Array.isArray(cash?.history)?cash.history.flatMap(row=>numeric(row?.period)&&numeric(row?.perShare)?[cashFlowPeriodLabel(row.period)+' '+row.perShare.toFixed(2)]:[]).slice(-3):[];
  return history.length?history.join(' → ')+' 元':'';
 };
 const comparison=strengthMetrics[s.market+':'+screenSymbol(s.symbol)];
 const relative=index&&technicalReady&&comparison?.date===benchmark?.date?stockStrengthPosition(comparison,q):null;
 const stockPct=comparison?.date===q?.date&&numeric(q?.pct)?q.pct:numeric(comparison?.changePercent)?comparison.changePercent:null;
 if(relative&&index&&benchmark){
  if(index.tier<3)truth.relativeStrength=relative.above5&&relative.tier>index.tier;
  else if(relative.tier<3||relative.bias<=index.bias)truth.relativeStrength=false;
  else if(numeric(stockPct))truth.relativeStrength=stockPct>=benchmark.changePercent;
 }
 const indicatorTag=(c:Condition)=>c==='relativeStrength'&&relative?`位階 ${relative.tier} · 月線乖離 ${(relative.bias*100).toFixed(2)}%`:c.startsWith('kd')?`K ${m!.kdK!.toFixed(1)} / D ${m!.kdD!.toFixed(1)}`:c.startsWith('macd')?(numeric(m?.dif)&&numeric(m?.dem)?`DIF ${m.dif.toFixed(2)} / DEM ${m.dem.toFixed(2)} / OSC ${m.osc!.toFixed(2)}`:`OSC ${m!.osc!.toFixed(2)}`):c==='rsiBull'?`6RSI ${m!.rsi6!.toFixed(1)} / 12RSI ${m!.rsi12!.toFixed(1)}`:c==='burger'?m?.burgerValues||'':c==='threeRatesUp'?financialTag:c==='cashFountain'?cashTag():'';
 const unknown=conditions.filter(c=>truth[c]===undefined),matches=conditions.every(c=>truth[c]===true),tags=conditions.filter(c=>truth[c]===true).map(c=>c==='foreignBuy'?`外資連買${fs}日`:c==='trustBuy'?`投信連買${ts}日`:c==='volume'?`量增${ratio!.toFixed(1)}倍${ratioDays!==undefined?`（基準${ratioDays}日）`:''}`:smartConditions.find(v=>v[0]===c)![1]+(indicatorTag(c)?' · '+indicatorTag(c):''));
 return {...s,symbol:screenSymbol(s.symbol),name:q&&'name'in q&&typeof q.name==='string'?q.name:s.name||s.symbol,date:last?.date,price,pct:relative?stockPct:pct,relativeDate:relative?comparison?.date:undefined,relative,amount:last&&numeric(price)?last.total*price:null,truth,unknown,matches,metrics:m,tags,foreignStreak:fs,trustStreak:ts,totalStreak};});
}

// Null means unavailable. In particular zero and false are valid observations.
export function mergePresent<T extends object>(before:T|undefined, incoming:T):T {
 const result={...incoming,...before};
 for(const key of Object.keys(incoming) as (keyof T)[]){
  const value=incoming[key];
  if(value!=null && (typeof value!=='number'||Number.isFinite(value)))result[key]=value;
 }
 return result;
}

const dailyFields=['maCross','open','close','high','low','volume','changePercent','availablePriceDays','historyPartial',
 'ma5','ma10','ma20','ma5Days','ma10Days','ma20Days','volumeDays5','volumeDays20','volumeRatio5','volumeRatio20',
 'volumeAverage5','volumeAverage20','high20','breakout20','kdK','kdD','kdPrevK','kdPrevD','kdHigh3',
 'dif','dem','osc','previousOsc','rsi6','rsi12','technicalVersion','r2Technical','historyFrom'] as const;

export function mergeScreenMetric(old:ScreenMetric|undefined,row:ScreenMetric):ScreenMetric {
 if(!old)return row;
 const base={...old},next={...row};
 // Never attach a previous session's indicator to a new closing price.
 if(old.date!==row.date){
  const older=(old.date??'')<(row.date??'')?base:next;
  delete older.date;
  for(const key of dailyFields)delete older[key];
 }
 if(old.revenueMonth!==row.revenueMonth){
  const older=(old.revenueMonth??'')<(row.revenueMonth??'')?base:next;
  for(const k of ['revenueMonth','revenue','mom','yoy','revenueGrowthMonths','revenueGrowing','revenueHigh12'] as const)delete older[k];
 }
 if(old.valuationDate!==row.valuationDate){
  const older=(old.valuationDate??'')<(row.valuationDate??'')?base:next;
  for(const k of ['pe','pb','yield','valuationDate'] as const)delete older[k];
 }
 // A missing/short ratio cannot inherit another provider's longer sample count.
 for(const layer of [base,next])for(const n of [5,20] as const){
  const key=`volumeRatio${n}` as const;
  if((layer[`volumeDays${n}`]??0)<n)delete layer[key];
 }
 const result=mergePresent(base,next);
 if(base.maCross&&next.maCross&&base.maCross.date===next.maCross.date&&
    base.maCross.close===next.maCross.close&&base.maCross.previousDate===next.maCross.previousDate&&
    base.maCross.samples>next.maCross.samples)result.maCross=base.maCross;
 for(const key of ['availablePriceDays','ma5Days','ma10Days','ma20Days','volumeDays5','volumeDays20'] as const){
  if(numeric(base[key])&&numeric(next[key]))result[key]=Math.max(base[key],next[key]);
 }
 return result;
}

const conflicts: [Condition,Condition][]=[
 ['foreignBuy','foreignSell'],['trustBuy','trustSell'],['totalBuy','totalSell'],
 ['together','foreignSell'],['together','trustSell'],['trustTurn','trustSell'],['trustTurn','trustBuy'],
 ['totalSell','unusual'],['totalSell','participation'],['kdHigh','kdLow']
];
export function screenConflicts(selected:Condition[]){
 return conflicts.filter(pair=>pair.every(c=>selected.includes(c)))
  .map(pair=>pair.map(c=>smartConditions.find(([id])=>id===c)![1]).join(' ＋ '));
}
export function resultStatus(loading:boolean,total:number,unknown:number,matches:number){
 if(loading)return '資料載入中…';
 if(!total||(!matches&&unknown))return '資料不足無法判定';
 return matches?'共 '+matches+' 檔':'確認符合 0 檔';
}
export function missingMarkets(rows:{market:ScreenMetric['market'];truth:Partial<Record<Condition,boolean>>}[],conditions:Condition[]){
 return (['TWSE','TPEx'] as const).filter(market=>rows.some(row=>row.market===market&&conditions.some(c=>row.truth[c]===undefined)));
}
