import type {Bar} from './analysis';

export function closedBars(input:Bar[],now=new Date()){
 const t=new Date(now.getTime()+28800000),date=t.toISOString().slice(0,10),done=t.getUTCHours()*60+t.getUTCMinutes()>=870;
 return input.filter(b=>b.date<date||(b.date===date&&done));
}

const mean=(v:number[])=>v.reduce((a,b)=>a+b,0)/(v.length||1);
const atr14=(bars:Bar[])=>{const w=bars.slice(-15);if(w.length<2)return 0;return mean(w.slice(1).map((b,i)=>Math.max(b.high-b.low,Math.abs(b.high-w[i].close),Math.abs(b.low-w[i].close))))};

export function deductions(input:Bar[],now=new Date()){
 const bars=closedBars(input,now),last=bars.at(-1);
 return {date:last?.date,provisional:bars.length!==input.length,rows:[5,10,20,60].map(period=>{
  const window=bars.slice(-period),drop=window.length===period?window[0]:null,ma=drop?mean(window.map(b=>b.close)):null;
  const nextDrops=bars.length>=period+4?bars.slice(bars.length-period,bars.length-period+5).map(b=>({date:b.date,price:b.close})):[];
  const flatNext=drop&&ma!==null&&last?ma+(last.close-drop.close)/period:null;
  const direction=drop&&last?last.close>drop.close?'扣低值・平盤假設均線偏上':'扣高值・平盤假設均線偏下':'資料不足';
  const next5=nextDrops.map((d,i)=>({step:i+1,date:d.date,price:d.price,bias:last?(last.close>d.price?'偏上':'偏下'):'—'}));
  return{period,ma,dropDate:drop?.date,drop:drop?.close??null,flatNext,direction,next5};
 })};
}

function pivots(bars:Bar[],key:'high'|'low',width=2,lookback=100){
 const start=Math.max(width,bars.length-lookback);
 return bars.map((b,i)=>({price:b[key],index:i,date:b.date,bar:b})).filter(p=>p.index>=start&&p.index<bars.length-width&&Array.from({length:width*2},(_,j)=>j<width?j-width:j-width+1).every(d=>key==='high'?p.price>=bars[p.index+d][key]:p.price<=bars[p.index+d][key]));
}

export function marketStructure(input:Bar[],now=new Date()){
 const bars=closedBars(input,now),last=bars.at(-1);if(!last||bars.length<45)return null;
 const prior=bars.slice(-31,-1),upper=Math.max(...prior.map(b=>b.high)),lower=Math.min(...prior.map(b=>b.low)),atr=atr14(bars);
 const hi=pivots(bars,'high',2,80).slice(-3),lo=pivots(bars,'low',2,80).slice(-3);
 const lastHi=hi.at(-1),prevHi=hi.at(-2),lastLo=lo.at(-1),prevLo=lo.at(-2);
 const up=!!(lastHi&&prevHi&&lastLo&&prevLo&&lastHi.price>prevHi.price&&lastLo.price>prevLo.price);
 const down=!!(lastHi&&prevHi&&lastLo&&prevLo&&lastHi.price<prevHi.price&&lastLo.price<prevLo.price);
 const range=(upper-lower)/last.close,nearTop=prior.filter(b=>b.high>=upper-(upper-lower)*.13).length,nearBottom=prior.filter(b=>b.low<=lower+(upper-lower)*.13).length,box=range<=.18&&nearTop>=2&&nearBottom>=2;
 const recent=bars.slice(-45),firstHalf=recent.slice(0,Math.floor(recent.length/2)),secondHalf=recent.slice(Math.floor(recent.length/2));
 const oldRange=Math.max(...firstHalf.map(b=>b.high))-Math.min(...firstHalf.map(b=>b.low));
 const newRange=Math.max(...secondHalf.map(b=>b.high))-Math.min(...secondHalf.map(b=>b.low));
 const contracting=newRange<oldRange*.72;
 const highSlope=lastHi&&prevHi?(lastHi.price-prevHi.price)/Math.max(1,lastHi.index-prevHi.index):0;
 const lowSlope=lastLo&&prevLo?(lastLo.price-prevLo.price)/Math.max(1,lastLo.index-prevLo.index):0;
 const channel=up||down?Math.abs(highSlope-lowSlope)<=Math.max(atr*.08,last.close*.0015):false;
 const triangle=contracting&&lastHi&&prevHi&&lastLo&&prevLo&&lastHi.price<=prevHi.price+atr*.25&&lastLo.price>=prevLo.price-atr*.25;
 const breakout=last.close>upper+Math.max(atr*.12,last.close*.001),breakdown=last.close<lower-Math.max(atr*.12,last.close*.001);
 let label='結構混合／等待方向',advice='目前高低點關係尚未形成單一清楚結構，先觀察主要區間上下緣、均線與量價確認。';
 if(breakout){label='箱型／區間向上突破';advice='收盤已越過近 30 日主要上緣，觀察突破後是否守住上緣與量能是否延續。';}
 else if(breakdown){label='箱型／區間向下跌破';advice='收盤跌破近 30 日主要下緣，反彈先視原下緣為壓力並留意量能。';}
 else if(triangle){label='三角收斂';advice='高低點逐步收斂，等待有效突破上緣或跌破下緣後再選方向。';}
 else if(up&&channel){label='上升通道';advice='高低點同步墊高且斜率接近，回檔優先觀察通道下緣與主要均線支撐。';}
 else if(down&&channel){label='下降通道';advice='高低點同步下移且斜率接近，反彈優先檢查通道上緣與主要均線壓力。';}
 else if(up){label='上升趨勢';advice='高點與低點同步墊高，觀察回檔低點及主要均線支撐。';}
 else if(down){label='下降趨勢';advice='高點與低點同步下移，反彈需檢查上方結構壓力。';}
 else if(box){label='箱型整理';advice='以箱頂與箱底作為主要整理邊界，小 K 棒短壓力不單獨視為結構反轉。';}
 return {label,date:last.date,upper,lower,up,down,box,channel,triangle,advice,preview:bars.slice(-60),highs:hi.slice(-2).map(x=>({price:x.price,index:x.index,date:x.date,high:x.price})),lows:lo.slice(-2).map(x=>({price:x.price,index:x.index,date:x.date,low:x.price}))};
}

type Resistance={price:number;date:string;reason:string;weight:number};
export function majorResistance(bars:Bar[],entry:number){
 const recent=bars.slice(-260),last=recent.at(-1);if(!last)return [];
 const atr=Math.max(atr14(recent),entry*.008),levels:Resistance[]=[];
 const add=(price:number,date:string,reason:string,weight:number)=>{if(Number.isFinite(price)&&price>entry)levels.push({price,date,reason,weight})};
 // Major moving averages only. MA5/10 are deliberately excluded from target selection because they create too much friction/churn.
 for(const period of [20,60,120,240])if(recent.length>=period){const price=mean(recent.slice(-period).map(b=>b.close));if(price>entry)add(price,last.date,`MA${period} 主要均線壓力`,period>=120?5:4)}
 for(let i=1;i<recent.length-1;i++){
  const b=recent[i],after=recent.slice(i+1),body=Math.abs(b.close-b.open),range=Math.max(.0001,b.high-b.low),volAvg=i>=20?mean(recent.slice(i-20,i).map(x=>x.volume)):0;
  const largeBody=body>=Math.max(atr*1.1,b.open*.022)&&body/range>=.55;
  const heavy=volAvg>0&&b.volume>=volAvg*1.8&&range>=atr*.9;
  if((largeBody||heavy)&&b.high>entry&&!after.some(x=>x.close>b.high+atr*.15))add(Math.max(entry<Math.min(b.open,b.close)?Math.min(b.open,b.close):b.high,entry+atr*.45),b.date,largeBody&&heavy?'大量長 K 套牢／高點壓力':largeBody?'大 K 實體／高點壓力':'大量 K 棒壓力',5);
  if(i>=5&&i<recent.length-5&&recent.slice(i-5,i+6).every(x=>x.high<=b.high)&&b.high>entry){
   const prominence=b.high-Math.min(...recent.slice(i+1,i+6).map(x=>x.low));
   if(prominence>=Math.max(atr*2.2,b.high*.035)&&!after.some(x=>x.close>b.high+atr*.15))add(b.high,b.date,'重要波段轉折高點',5);
  }
  // Down-gap overhead supply: preserve unfilled or only partially filled gaps.
  const p=recent[i-1];if(b.high<p.low){const gapLow=b.high,gapHigh=p.low,maxAfter=after.length?Math.max(...after.map(x=>x.high)):gapLow;if(maxAfter<gapHigh-atr*.05)add(Math.max(entry+atr*.45,Math.max(gapLow,maxAfter)),b.date,'未完全回補缺口壓力',6)}
 }
 // Merge near-duplicate levels into one structural zone, preferring stronger evidence. This intentionally ignores tiny K-bar friction.
 const sorted=levels.filter(x=>x.price>=entry+Math.max(atr*.45,entry*.008)).sort((a,b)=>a.price-b.price||b.weight-a.weight),merged:Resistance[]=[];
 for(const level of sorted){const prior=merged.at(-1);if(prior&&Math.abs(level.price-prior.price)<=Math.max(atr*.45,entry*.009)){if(level.weight>prior.weight)merged[merged.length-1]=level;continue}merged.push(level)}
 return merged;
}
