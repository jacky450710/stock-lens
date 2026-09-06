import {detectPatterns} from './patterns';
import type {Bar} from './analysis';
export const TRADE_RULES={minRR:2,maxRiskPct:7,volumeRatio:1.5,pivotWidth:2,longBodyPct:2.5,locationLookback:10,locationMovePct:3,smallBodyRatio:.3};
export type TradeScenario={id:string,title:string,entry:number,stop:number,target:number|null,targetDate:string|null,risk:number,riskPct:number,reward:number|null,rr:number|null,status:string,ready:boolean,triggered:boolean,reason:string,condition:string,stopBasis:string,checks:{label:string,pass:boolean}[]};
export function tick(price:number,etf=false){return etf?(price<50?.01:.05):price<10?.01:price<50?.05:price<100?.1:price<500?.5:price<1000?1:5}
export function roundPrice(price:number,direction:'up'|'down',etf=false){const t=tick(price,etf);return Number(((direction==='up'?Math.ceil(price/t-1e-8):Math.floor(price/t+1e-8))*t).toFixed(2))}
function above(price:number,etf:boolean){return roundPrice(price+tick(price,etf),'up',etf)}
function below(price:number,etf:boolean){return roundPrice(price-tick(Math.max(.01,price-.00001),etf),'down',etf)}
export function rewardRisk(entry:number,stop:number,target:number|null){
 if(!Number.isFinite(entry)||!Number.isFinite(stop)||entry<=0||stop<=0||stop>=entry)return {valid:false,error:'做多計畫須符合：0 < 停損價 < 進場價。',risk:null,riskPct:null,reward:null,rr:null};
 const risk=entry-stop,riskPct=risk/entry*100;
 if(target===null)return {valid:true,error:null,risk,riskPct,reward:null,rr:null};
 if(!Number.isFinite(target)||target<=entry)return {valid:false,error:'目標價必須高於進場價，才能計算做多風報比。',risk,riskPct,reward:null,rr:null};
 const reward=target-entry;return {valid:true,error:null,risk,riskPct,reward,rr:reward/risk};
}
const mean=(v:number[])=>v.reduce((a,b)=>a+b,0)/v.length;
export function tradePlan(input:Bar[],id='',now=new Date()){
 // Same-day quotes are provisional until 14:30 Taipei time; no intraday confirmation.
 const taipei=new Date(now.getTime()+8*3600000),today=taipei.toISOString().slice(0,10),minutes=taipei.getUTCHours()*60+taipei.getUTCMinutes();
 const bars=input.filter(b=>b.date<today||(b.date===today&&minutes>=870));
 if(bars.length<65)return {available:false,reason:'至少需要 65 筆已收盤日線，才能建立進出場計畫。'};
 const n=bars.length-1,last=bars[n],prev=bars[n-1],first=bars[n-2],etf=/^00/.test(id),ma=(end:number,len:number)=>mean(bars.slice(end-len+1,end+1).map(b=>b.close));
 const ma5=ma(n,5),ma20=ma(n,20),ma20Past=ma(n-5,20),volMean=mean(bars.slice(n-20,n).map(b=>b.volume)),volume=volMean>0?last.volume/volMean:0;
 const pivots=(low:boolean)=>bars.map((b,i)=>({price:low?b.low:b.high,index:i,date:b.date})).filter(p=>p.index>=Math.max(2,n-120)&&p.index<=n-2&&[-2,-1,1,2].every(o=>low?p.price<bars[p.index+o].low:p.price>bars[p.index+o].high));
 const highs=pivots(false),lows=pivots(true),twoH=highs.slice(-2),twoL=lows.slice(-2),enough=twoH.length===2&&twoL.length===2;
 const higher=enough&&twoH[1].price>twoH[0].price&&twoL[1].price>twoL[0].price,lower=enough&&twoH[1].price<twoH[0].price&&twoL[1].price<twoL[0].price;
 const trendOK=last.close>ma20&&ma20>ma20Past&&last.close>ma5&&!lower;
 const bodyPct=(b:Bar)=>Math.abs(b.close-b.open)/b.open*100,red=(b:Bar)=>b.close>b.open,black=(b:Bar)=>b.close<b.open,long=(b:Bar)=>bodyPct(b)>=TRADE_RULES.longBodyPct;
 const before2=prev.close/bars[n-11].close-1,before3=first.close/bars[n-12].close-1;
 const low2=before2<-.03,high2=before2>.03,low3=before3<-.03,high3=before3>.03;
 const signals:{name:string,bias:'bull'|'bear'|'neutral',detail:string,source:string}[]=[];
 const add=(name:string,bias:'bull'|'bear'|'neutral',detail:string,source:string)=>signals.push({name,bias,detail,source});
 if(low2&&black(prev)&&long(prev)&&red(last)&&long(last))add('低檔雙 K 轉強','bull','先前走弱後，長黑接長紅；需搭配趨勢及後續收盤確認。','《抓住K線獲利無限》PDF 第175頁（書頁173）');
 if(high2&&red(prev)&&long(prev)&&black(last)&&long(last))add('高檔雙 K 轉弱','bear','先前走高後，長紅接長黑；留意反轉而非直接認定趨勢結束。','《抓住K線獲利無限》PDF 第152頁（書頁150）');
 const small=Math.abs(prev.close-prev.open)<=Math.abs(first.close-first.open)*TRADE_RULES.smallBodyRatio;
 if(low3&&black(first)&&long(first)&&small&&red(last)&&long(last)&&last.close>(first.open+first.close)/2)add('晨星候選','bull','低檔長黑、小實體、長紅組合；本程式另要求收回首根實體中點。','《抓住K線獲利無限》PDF 第217頁（書頁215）');
 if(high3&&red(first)&&long(first)&&small&&black(last)&&long(last)&&last.close<(first.open+first.close)/2)add('夜星候選','bear','高檔長紅、小實體、長黑組合；本程式另要求跌破首根實體中點。','《抓住K線獲利無限》PDF 第200頁（書頁198）');
 if(last.high>last.low&&Math.abs(last.close-last.open)/(last.high-last.low)<.1)add('十字線觀察','neutral','實體小於當日振幅 10%；方向需後續確認，門檻為程式定義。','K 線基本觀念的程式化篩選');
 const formation=detectPatterns(bars,now),mWarning=formation.m.confirmed,conflicting=formation.conflict;
 const bearish=signals.some(s=>s.bias==='bear')||mWarning||conflicting,historical=bars.slice(Math.max(0,n-240),n),prior20=bars.slice(n-20,n),priorHigh=Math.max(...prior20.map(b=>b.high));
 const historicalTargets=(entry:number)=>{const peaks=historical.map((b,i)=>({price:b.high,date:b.date,index:i})).filter(p=>p.index>=2&&p.index<historical.length-2&&[-2,-1,1,2].every(o=>p.price>=historical[p.index+o].high));const possible=[...peaks,{price:Math.max(...historical.map(b=>b.high)),date:historical.reduce((a,b)=>a.high>b.high?a:b).date}].filter(p=>p.price>entry).sort((a,b)=>a.price-b.price);return possible[0]||null};
 const recentPullback=prev.close<first.close||prev.low<first.low||last.low<=ma5;
 const kTriggered=red(last)&&recentPullback&&last.close>prev.high;
 const breakTriggered=red(last)&&last.close>priorHigh&&volume>=TRADE_RULES.volumeRatio;
 const scenarios:TradeScenario[]=[{id:'pullback',title:'回檔轉強・K 線續攻',triggered:kTriggered,level:last.high,condition:`等待紅 K 收盤突破訊號高點，且月線上揚、價格站上 5／20 日線；已觸發時以最新收盤價作成交試算基準。`,reason:'順勢回檔後再轉強，避免在下降趨勢中僅憑紅 K 接刀。'},{id:'breakout',title:'帶量突破・前高續攻',triggered:breakTriggered,level:Math.max(priorHigh,last.high),condition:`等待紅 K 收盤突破近 20 日高點，成交量至少為前 20 日均量 1.5 倍，並符合多方均線條件。`,reason:'突破以收盤確認；成交量倍數及 20 日區間為程式化條件。'}].map(s=>{
  const entry=s.triggered?roundPrice(last.close,'up',etf):above(s.level,etf),stop=below(last.low,etf),targetPoint=historicalTargets(entry),target=targetPoint?roundPrice(targetPoint.price,'down',etf):null,calc=rewardRisk(entry,stop,target);
  const risk=calc.risk??0,riskPct=calc.riskPct??0,rr=calc.rr;
  const checks=[{label:'月線上揚，收盤站上 5／20 日線',pass:trendOK},{label:'無高檔反轉、已確認 M 頭或型態衝突',pass:!bearish},{label:s.id==='breakout'?'紅 K 收盤突破前高且帶量':'回檔後紅 K 收盤突破前一日高點',pass:s.triggered},{label:'暫定停損距離不超過 7%',pass:calc.valid&&riskPct<=7},{label:'有歷史壓力目標且報酬／風險 ≥ 2',pass:rr!==null&&rr>=2}];
  const ready=checks.every(c=>c.pass);const status=!calc.valid?'點位無效':mWarning?'M 頭已確認・暫緩做多':conflicting?'多空型態衝突・等待':!trendOK||bearish?'趨勢未配合・暫不做多':riskPct>7?'停損距離過大・放棄此計畫':target===null?'沒有明確目標・等待':rr!==null&&rr<2?'風報不足・等待更好位置':!s.triggered?'等待收盤訊號':'可列入進場觀察';
  return {id:s.id,title:s.title,entry,stop,target,targetDate:targetPoint?.date||null,risk,riskPct,reward:calc.reward,rr,status,ready,triggered:s.triggered,reason:s.reason,condition:s.condition,stopBasis:'暫以最新已收盤 K 線低點下方一檔作防守。實際進場當日低點尚未知，成交後需依進場日 K 線重設；超過 7% 則放棄。',checks};
 });
 return {available:true,date:last.date,excludedProvisional:bars.length!==input.length,trend:higher?'高點與低點墊高':lower?'高點與低點下移':enough?'波段方向混合／整理':'轉折數不足',trendOK,ma5,ma20,volume,signals,scenarios,exit:{previousLow:prev.low,nextLow:last.low,ma5,brokenPrevious:last.close<prev.low,brokenMA5:last.close<ma5},rules:TRADE_RULES};
}
