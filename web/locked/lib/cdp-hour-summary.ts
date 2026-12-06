import {hourlyIndicators,type CdpCloseReference,type CdpReference} from './cdp-resonance';
import {assertIntradayPublication,type HourBar} from './intraday-candles';
import {quoteTick} from './price-format';
import {taipeiDate} from './live-market';

export const CDP_HOUR_V1=Object.freeze({nearPct:.003,trendPct:.001,trendBars:3});
export type CdpHourState='強多共振'|'偏多觀察'|'偏空觀察'|'無明確共振';
export type CdpHourSummary={state:CdpHourState;eligible:boolean;reason:string;reasons:string[];
 symbol:string;levels:CdpReference['levels']|null;price:number|null;close60:number|null;ma60:number|null;ma5?:number|null;ma10?:number|null;ma20?:number|null;
 aboveMa60:boolean|null;trend:'上'|'下'|'盤整'|null;basicResonance:boolean|null;
 cdpDate:string|null;hourDate:string|null;lastEndTime:string|null;source:string|null;
 nearDistance:number|null;trendThreshold:number|null};
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;

/** Observation presenter only. Reuses existing CDP/MA math and publication gate. */
export function summarizeCdpHour(reference:(CdpCloseReference&{applicableTradeDate?:string})|null,snapshot:any,price:number|null,now=new Date(),nextSession=false):CdpHourSummary{
 const cdpDate=reference?.applicableTradeDate||null;
 const result:CdpHourSummary={state:'無明確共振',eligible:false,reason:'',reasons:[],symbol:reference?.symbol||'',
  levels:reference?.levels||null,price:positive(price)?price:null,close60:null,ma60:null,aboveMa60:null,trend:null,
  basicResonance:null,cdpDate,hourDate:null,lastEndTime:null,source:null,
  nearDistance:null,trendThreshold:null};
 const unavailable=(reason:string)=>({...result,reason,reasons:[reason]});
 const l=reference?.levels;
 if(!snapshot)return unavailable('60 分 K 暫不可用');
 try{assertIntradayPublication(snapshot,undefined,now);}catch{return unavailable('60 分 K 未通過可信資料驗證');}
 if(snapshot.intervalMinutes===15||reference&&snapshot.symbol!==reference.symbol)return unavailable('60 分 K 與股票資料不一致');
 const bars:HourBar[]=snapshot.bars.filter((b:HourBar)=>!b.provisional&&b.completeness==='complete'&&!b.sessionKind&&Date.parse(b.endTime)<=now.getTime());
 if(!bars.length)return unavailable('60 分 K 暫不可用');
 result.symbol=snapshot.symbol;result.hourDate=bars.at(-1)!.tradeDate;result.lastEndTime=bars.at(-1)!.endTime;result.source=snapshot.sourceLabel||snapshot.source;
 result.close60=bars.at(-1)!.close;
 const averages=hourlyIndicators(bars).ma,ma=averages.MA60.at(-1);
 result.ma5=averages.MA5.at(-1)??null;result.ma10=averages.MA10.at(-1)??null;result.ma20=averages.MA20.at(-1)??null;
 if(bars.length>=CDP_HOUR_V1.trendBars){
  const last=bars.slice(-CDP_HOUR_V1.trendBars),delta=last.at(-1)!.close-last[0].close;
  const threshold=Math.max(quoteTick(result.close60,snapshot.symbol),result.close60*CDP_HOUR_V1.trendPct);
  const up=last.every((b,i)=>!i||b.close>=last[i-1].close),down=last.every((b,i)=>!i||b.close<=last[i-1].close);
  result.trend=delta>threshold&&up?'上':delta< -threshold&&down?'下':'盤整';result.trendThreshold=threshold;
 }
 if(!positive(ma))return unavailable('完整 60 分 K 不足 60 根，先顯示可用均線與趨勢');
 result.ma60=ma;result.aboveMa60=result.close60>ma;
 if(nextSession)return {...result,reason:'依最近已完成的 60 分 K 顯示均線與趨勢。'};
 if(!reference||!l||!Object.values(l).every(positive)||!(l.AL<=l.NL&&l.NL<=l.CDP&&l.CDP<=l.NH&&l.NH<=l.AH)||
  !cdpDate||!/^\d{4}-\d{2}-\d{2}$/.test(cdpDate)||reference.sourceTradeDate>=cdpDate||cdpDate>taipeiDate(now))
  return unavailable('CDP 五價位資料不足，暫無法判定共振');
 if(!positive(price))return unavailable('可信現價不足，暫無法判定共振');
 if(result.hourDate!==cdpDate)return unavailable(`資料日期不同：CDP 適用 ${cdpDate}，60 分 K ${result.hourDate}`);
 if(snapshot.stale||snapshot.refreshFailed)return unavailable('目前為最近有效分時快取，更新待確認，暫無法判定目前共振');
 const nearDistance=Math.max(quoteTick(l.NH,reference.symbol),l.NH*CDP_HOUR_V1.nearPct),nearNh=price>=l.NH-nearDistance;
 const nearCdp=Math.abs(price-l.CDP)<=Math.max(quoteTick(l.CDP,reference.symbol),l.CDP*CDP_HOUR_V1.nearPct);
 result.nearDistance=nearDistance;result.eligible=true;
 const priceUp=price>l.CDP,priceDown=price<l.CDP,hourUp=result.close60>ma,hourDown=result.close60<ma;
 if(priceUp&&nearNh&&hourUp&&result.trend==='上'){
  result.state='強多共振';result.reason='現價位於 CDP 上方並接近或越過 NH，60 分價格與趨勢同向偏多。';
 }else if((priceUp&&hourUp&&result.trend!=='下')||(nearCdp&&hourUp&&result.trend==='上')){
  result.state='偏多觀察';result.reason=nearCdp&&!priceUp?'現價接近 CDP，60 分結構轉強，觀察是否收復並維持。':'價格與 MA60 偏多，NH 或趨勢條件尚未全部成立。';
 }else if((priceUp&&hourDown)||(priceDown&&hourUp)||(priceUp&&result.trend==='下')||((priceDown||hourDown)&&result.trend==='上')){
  result.reason='CDP 與 60 分訊號互相矛盾，等待方向一致。';
 }else if(priceDown||hourDown){
  result.state='偏空觀察';result.reason='現價低於 CDP 或 60 分收盤低於 MA60，觀察是否收復關鍵位置。';
 }else result.reason='價格接近關鍵線或維持盤整，目前沒有明確共振。';
 result.basicResonance=result.state==='強多共振'||result.state==='偏多觀察';
 result.reasons=[priceUp?'現價高於 CDP':priceDown?'現價低於 CDP':'現價碰到 CDP',hourUp?'60 分收盤高於 MA60':hourDown?'60 分收盤低於 MA60':'60 分收盤碰到 MA60',`近 ${CDP_HOUR_V1.trendBars} 根已完成 60 分 K：${result.trend}`];
 return result;
}
