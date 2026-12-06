import {analyze} from './analysis';
export const MOVING_AVERAGE_RISK_CONFIG=Object.freeze({lookback:60,minimumReference:20,referencePercentile:.9,deviationFloorPct:2,referenceMultiplier:1.5,volatilityMultiplier:2.5,confirmedCloses:2,volumeConfirmation:1.5,fallingSlopeRisk:10,firstBreakScore:40,continuedBreakScore:65,confirmedVolumeRisk:10});
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const quantile=(v:number[],p:number)=>{const a=[...v].sort((x,y)=>x-y),i=(a.length-1)*p,l=Math.floor(i);return a[l]+(a[Math.ceil(i)]-a[l])*(i-l)};
/** Completed, validated daily series only. Live touches never confirm a breakdown. */
export function movingAverageRisk(input:any[]){
 const bars=input.filter(b=>b.provisional!==true),cfg=MOVING_AVERAGE_RISK_CONFIG;
 const a=bars.length?analyze(bars,'risk'):null,last=bars.at(-1),n=bars.length-1;
 const deviations=[5,10,20].map(period=>{const series=a?.['m'+period as 'm5'|'m10'|'m20']||[],ma=series[n],current=finite(ma)&&ma>0?(last.close/ma-1)*100:null;
  const history=bars.slice(Math.max(0,n-cfg.lookback),n).map((b,i)=>{const m=series[Math.max(0,n-cfg.lookback)+i];return finite(m)&&m>0?Math.abs((b.close/m-1)*100):null}).filter(finite);
  const ref=history.length>=cfg.minimumReference?quantile(history,cfg.referencePercentile):null;
  const returns=bars.slice(-21).slice(1).map((b,i)=>100*(b.close/bars.slice(-21)[i].close-1)),mean=returns.length?returns.reduce((s,v)=>s+v,0)/returns.length:null;
  const volatility=returns.length>=20?Math.sqrt(returns.reduce((s,v)=>s+(v-mean!)**2,0)/returns.length):null;
  const threshold=ref!==null?Math.max(cfg.deviationFloorPct,ref*cfg.referenceMultiplier,(volatility||0)*cfg.volatilityMultiplier):null;
  const score=current===null||threshold===null?null:Math.abs(current)>threshold?75:Math.abs(current)>threshold/cfg.referenceMultiplier?45:15;
  return {period,ma:finite(ma)?ma:null,deviationPct:current,referencePct:ref,referenceCount:history.length,thresholdPct:threshold,score,status:score===null?'partial':score>=65?'擴大':score>=35?'偏高':'正常'};
 });
 const m10=a?.m10||[],valid=finite(m10[n])&&m10[n]!>0,previousValid=finite(m10[n-1])&&m10[n-1]!>0;
 let consecutive=0;if(valid)for(let i=n;i>=0&&finite(m10[i])&&bars[i].close<m10[i]!;i--)consecutive++;
 const below=valid&&last.close<m10[n]!,wasBelow=previousValid&&bars[n-1].close<m10[n-1]!,slope=valid&&previousValid?100*(m10[n]!/m10[n-1]!-1):null;
 const state=!valid?'unavailable':!previousValid?'partial':below?wasBelow?'continued':'first':wasBelow?'reclaimed':'above';
 const volumeBase=bars.length>=21?bars.slice(-21,-1).reduce((s,b)=>s+b.volume,0)/20:null,volumeRatio=volumeBase&&volumeBase>0?last.volume/volumeBase:null;
 const volumeConfirmed=volumeRatio!==null&&volumeRatio>=cfg.volumeConfirmation;
 const score=state==='unavailable'||state==='partial'?null:below?Math.min(100,(consecutive>=cfg.confirmedCloses?cfg.continuedBreakScore:cfg.firstBreakScore)+(slope!==null&&slope<0?cfg.fallingSlopeRisk:0)+(volumeConfirmed?cfg.confirmedVolumeRisk:0)):state==='reclaimed'?25:10;
 return {deviations,breakdown:{state,score,close:last?.close??null,ma:valid?m10[n]:null,date:last?.date??null,breakdownDate:consecutive?bars[n-consecutive+1].date:null,consecutive,slope,volumeRatio,volumeConfirmed,labels:{unavailable:'MA10 尚未建立',partial:'前一期 MA10 待補',above:'有效收盤仍在 MA10 上方',first:'首次有效收盤跌破 MA10',continued:'連續有效收盤跌破 MA10',reclaimed:'跌破後有效收盤重新站回 MA10'}[state]},config:cfg};
}
