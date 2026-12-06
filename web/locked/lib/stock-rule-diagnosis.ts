import {analyze,type Bar} from './analysis';
import {dailyGaps} from './daily-gaps';
import {validDate} from './data-integrity';
import {closedBars,deductions,majorResistance,marketStructure} from './market-structure';
import {rewardRisk,roundPrice,tick,TRADE_RULES} from './trade-plan';
import {recentVolume} from './volume-comparison';

type DailyBar=Bar&{provisional?:boolean};
type Level={price:number;label:string};
type Rule={label:string;points:number;reason:string};
const minRewardRisk=1.5,maxRisk=.07,maxSupportDistance=.05;
const prices=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:2});
const price=(value:number)=>prices.format(value);
const positive=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>0;
const body=(bar:Bar)=>Math.abs(bar.close-bar.open);
const red=(bar:Bar)=>bar.close>bar.open;
const black=(bar:Bar)=>bar.close<bar.open;
const midpoint=(bar:Bar)=>(bar.open+bar.close)/2;
const long=(bar:Bar)=>body(bar)/bar.open*100>=TRADE_RULES.longBodyPct;
const nearest=(levels:Level[],value:number,support:boolean)=>levels.filter(level=>positive(level.price)&&
 (support?level.price<=value:level.price>value)).sort((a,b)=>support?b.price-a.price:a.price-b.price)[0]??null;

function candleRules(bars:Bar[]){
 const last=bars.at(-1)!,prior=bars.at(-2),first=bars.at(-3),context=bars.slice(-13,-3);
 const position=(bar:Bar)=>{
  if(context.length<5)return null;
  const high=Math.max(...context.map(b=>b.high)),low=Math.min(...context.map(b=>b.low));
  return high>low?(bar.close-low)/(high-low):null;
 };
 const highSide=(bar:Bar)=>(position(bar)??0)>=.65;
 const lowSide=(bar:Bar)=>(position(bar)??1)<=.35;
 const swing=last.high-last.low,upper=last.high-Math.max(last.open,last.close),lower=Math.min(last.open,last.close)-last.low;
 const singleBull=lowSide(last)&&swing>0&&lower>=Math.max(body(last)*2,swing*.5)&&upper<=swing*.2;
 const singleBear=highSide(last)&&swing>0&&upper>=Math.max(body(last)*2,swing*.5)&&lower<=swing*.2;
 const doubleBull=!!prior&&lowSide(prior)&&black(prior)&&red(last)&&last.open<=prior.close&&last.close>=prior.open;
 const doubleBear=!!prior&&highSide(prior)&&red(prior)&&black(last)&&last.open>=prior.close&&last.close<=prior.open;
 const small=!!first&&!!prior&&body(prior)<=body(first)*TRADE_RULES.smallBodyRatio;
 const tripleBull=!!first&&small&&lowSide(first)&&black(first)&&long(first)&&red(last)&&last.close>midpoint(first);
 const tripleBear=!!first&&small&&highSide(first)&&red(first)&&long(first)&&black(last)&&last.close<midpoint(first);
 const rules:Rule[]=[];
 const add=(label:string,bull:boolean,bear:boolean,reason:string)=>{
  if(context.length>=5)rules.push({label,points:bull?1:bear?-1:0,reason:bull||bear?reason:'近期未形成符合位置條件的反轉。'});
 };
 add('單 K 轉折',singleBull,singleBear,`${singleBull?'低檔長下影':'高檔長上影'}，${last.date} 高低 ${price(last.high)}／${price(last.low)}。`);
 if(prior)add('雙 K 轉折',doubleBull,doubleBear,`${doubleBull?'低檔多方吞噬':'高檔空方吞噬'}，首根實體 ${price(prior.open)}～${price(prior.close)}。`);
 if(first)add('三 K 轉折',tripleBull,tripleBear,`${tripleBull?'晨星候選':'夜星候選'}，收盤${tripleBull?'收回':'跌破'}首根實體 ½ ${price(midpoint(first))}。`);
 return {rules,bearish:singleBear||doubleBear||tripleBear};
}

function entryPlan(bars:Bar[],supportLevels:Level[],resistanceLevels:Level[],volume:number|null,ma5:number|null,marketPrice:number,symbol:string){
 const last=bars.at(-1)!,prior=bars.at(-2)!;
 const priorHigh=Math.max(...bars.slice(-21,-1).map(bar=>bar.high));
 const recovered=!!ma5&&last.low<=ma5||prior.close<bars.at(-3)!.close||prior.low<bars.at(-3)!.low;
 const breakout=red(last)&&last.close>priorHigh&&volume!==null&&volume>=TRADE_RULES.volumeRatio;
 const pullback=red(last)&&recovered&&last.close>prior.high;
 const setup=breakout?'突破關鍵 K':pullback?'回檔後轉強':'等待回後轉強或突破';
 const threshold=breakout?priorHigh:prior.high;
 const etf=symbol.startsWith('00');
 const entry=roundPrice(threshold+tick(threshold,etf),'up',etf);
 const base=nearest([...supportLevels,{price:last.low,label:'訊號 K 低點'},
  ...(breakout?[{price:threshold,label:'突破前高'}]:[])],entry,true);
 const rawStop=base?roundPrice(base.price-tick(Math.max(.01,base.price-.00001),etf),'down',etf):null;
 const targetLevel=nearest([...resistanceLevels,...majorResistance(bars,entry).map(level=>({price:level.price,label:level.reason}))]
  .map(level=>({...level,price:roundPrice(level.price,'down',etf)})),entry,false);
 const validTarget=targetLevel?.price??null;
 const riskOK=positive(rawStop)&&rawStop<entry&&(entry-rawStop)/entry<=maxRisk;
 const stop=riskOK?rawStop:null;
 const worst=stop!==null&&base?Math.min(entry*1.02,stop/(1-maxRisk),base.price*(1+maxSupportDistance),
  validTarget===null?Infinity:(validTarget+minRewardRisk*stop)/(1+minRewardRisk)):null;
 const end=worst===null?null:roundPrice(worst,'down',etf);
 const entryRange=end!==null&&end>=entry?[entry,end] as const:null;
 const rr=stop!==null&&validTarget!==null&&marketPrice<validTarget?rewardRisk(marketPrice,stop,validTarget).rr:null;
 const distance=base?(marketPrice/base.price-1):null;
 const noChase=(distance!==null&&distance>maxSupportDistance)||(rr!==null&&rr<minRewardRisk)||
  (validTarget!==null&&marketPrice>=validTarget)||(entryRange!==null&&marketPrice>entryRange[1]);
 return {setup,triggered:breakout||pullback,entryRange,stop,stopBasis:stop!==null?base?.label:null,
  target:validTarget,targetBasis:validTarget!==null?targetLevel?.label:null,rr,noChase,
  nearEntry:entryRange!==null&&marketPrice>=entryRange[0]&&marketPrice<=entryRange[1],
  reason:noChase?'勿追高。現價已離開觀察區，或潛在賺賠比低於 1.5 倍。':
  !riskOK?'防守點距觀察價超過 7% 或無有效支撐，先等待。':
  validTarget===null?'上方尚無可核對的第一目標價。':
  !entryRange?'現有點位無法同時符合防守距離上限與 1.5 倍賺賠比。':
  !breakout&&!pullback?'等待已收盤紅 K 確認轉強。':
  marketPrice<entryRange[0]?'現價低於觸發價，等待重新站上。':'觀察收盤能否持續守住觸發價。'};
}

export function stockRuleDiagnosis(input:DailyBar[],symbol:string,quote?:{price:number;date:string},now=new Date()){
 const bars=closedBars([...new Map(input.filter(bar=>bar&&!bar.provisional&&validDate(bar.date)&&
  [bar.open,bar.high,bar.low,bar.close].every(positive)&&bar.low<=Math.min(bar.open,bar.close)&&
  bar.high>=Math.max(bar.open,bar.close)).map(bar=>[bar.date,bar])).values()].sort((a,b)=>a.date.localeCompare(b.date)),now).slice(-260);
 const last=bars.at(-1);
 if(!last)return null;
 const quoteUsable=quote&&positive(quote.price)&&validDate(quote.date)&&quote.date>=last.date;
 const spot=quoteUsable?quote.price:last.close,spotDate=quoteUsable?quote.date:last.date;
 const result=analyze(bars,symbol),n=bars.length-1,mas=deductions(bars,now).rows.filter(row=>row.ma!==null);
 const checks:Rule[]=[],supports:Level[]=[],resistances:Level[]=[];
 const add=(label:string,points:number,reason:string)=>checks.push({label,points,reason});
 const level=(value:number,label:string)=> (value<=last.close?supports:resistances).push({price:value,label});
 const prior=bars.slice(-21,-1);
 if(prior.length){
  level(Math.min(...prior.map(bar=>bar.low)),`前 ${prior.length} 日低點`);
  level(Math.max(...prior.map(bar=>bar.high)),`前 ${prior.length} 日高點`);
 }
 if(mas.length){
  const sorted=(up:boolean)=>mas.length>=3&&mas.every((row,i)=>i===0||(up?mas[i-1].ma!>row.ma!:mas[i-1].ma!<row.ma!));
  add('均線排列',sorted(true)?2:sorted(false)?-2:0,
   `${sorted(true)?'多頭排列':sorted(false)?'空頭排列':'均線位階'} · ${mas.map(row=>`MA${row.period} ${price(row.ma!)}`).join(' / ')}。`);
 }
 for(const row of mas){
  const step=Math.sign(last.close-row.drop!);
  level(row.ma!,`MA${row.period}`);
  add(`MA${row.period} 扣抵`,step,`次日扣抵 ${row.dropDate} 的 ${price(row.drop!)}，若收平盤，均線${step>0?'偏上':step<0?'偏下':'持平'}。`);
 }
 const structure=marketStructure(bars,now);
 if(structure&&(structure.highs.length||structure.lows.length)){
  const high=structure.highs.at(-1),low=structure.lows.at(-1);
  if(high)level(high.price,'波段轉折高點');
  if(low)level(low.price,'波段轉折低點');
  add('浪型高低點',structure.up?2:structure.down?-2:0,[structure.label,
   high&&`高點 ${high.date} ${price(high.price)}`,low&&`低點 ${low.date} ${price(low.price)}`].filter(Boolean).join(' · '));
 }
 const heavy=bars.slice(-20).flatMap((bar,i,window)=>{
  const at=bars.length-window.length+i,{ratio}=recentVolume(bar,bars.slice(Math.max(0,at-20),at));
  return ratio!==null&&ratio>=TRADE_RULES.volumeRatio&&long(bar)?[{bar,ratio}]:[];
 });
 const lastRed=heavy.findLast(row=>red(row.bar));
 const volume=recentVolume(last,prior).ratio;
 if(!heavy.length&&volume!==null)add('大量紅／黑 K ½',0,'近 20 根可比量日 K 尚無符合量比與長實體門檻的成本價。');
 for(const row of [lastRed,heavy.findLast(item=>black(item.bar))]){
  if(!row)continue;
  const half=midpoint(row.bar),isRed=red(row.bar),label=`大量長${isRed?'紅':'黑'} ½`;
  level(half,label);
  add(label,Math.sign(last.close-half),`${row.bar.date} 實體中點 ${price(half)}，量比 ${row.ratio.toFixed(2)} 倍，${last.close>=half?'作支撐觀察':'作壓力觀察'}。`);
 }
 const gaps=dailyGaps(bars.slice(-60),{price:last.close}).gaps.filter(gap=>gap.status!=='filled'&&gap.position!=='inside');
 if(!gaps.length&&bars.length>=5)add('未回補缺口',0,'近期日 K 未發現可用的缺口支撐或壓力。');
 for(const position of ['support','resistance'] as const){
  const gap=gaps.filter(gap=>gap.position===position).sort((a,b)=>position==='support'?b.upper-a.upper:a.lower-b.lower)[0];
  if(!gap)continue;
  const support=position==='support';
  level(support?gap.upper:gap.lower,support?'缺口上緣':'缺口下緣');
  add(`未回補缺口${support?'支撐':'壓力'}`,support?1:-1,`${gap.date} ${price(gap.lower)}～${price(gap.upper)}${gap.status==='partial'?'（部分回補）':''}。`);
 }
 const candle=candleRules(bars);
 checks.push(...candle.rules);
 const previous=bars.at(-6);
 if(volume!==null&&previous){
  const exhaust=volume<=.5,divergence=last.close>previous.close&&volume<=.8;
  const points=exhaust||divergence?-1:volume>=TRADE_RULES.volumeRatio?Math.sign(last.close-previous.close):0;
  add('價量背離／窒息量',points,`近 5 日 ${price(previous.close)} → ${price(last.close)}，量比 ${volume.toFixed(2)} 倍。${exhaust?'窒息量，等量能回升。':divergence?'價升量縮。':points===0?'續看量價變化。':points>0?'價升放量。':'價跌放量。'}`);
 }
 if(bars.length>=9){
  const {k,d}=result.kd[n],priorKD=bars.length>=10?result.kd[n-1]:null;
  const cross=k>d&&priorKD&&priorKD.k<=priorKD.d?'黃金交叉':k<d&&priorKD&&priorKD.k>=priorKD.d?'死亡交叉':k>d?'K 在 D 上':k<d?'K 在 D 下':'K 與 D 持平';
  add('KD',Math.sign(k-d),`K ${k.toFixed(2)} / D ${d.toFixed(2)} · ${cross}。`);
 }
 if(bars.length>=34){
  const {dif,dea,hist}=result;
  add('MACD',Math.sign(hist[n]),`DIF ${dif[n].toFixed(2)} / DEM ${dea[n].toFixed(2)} / OSC ${hist[n].toFixed(2)}。`);
 }
 const score=checks.reduce((sum,row)=>sum+row.points,0),support=nearest(supports,last.close,true),resistance=nearest(resistances,last.close,false);
 const broken=mas.filter(row=>row.period!==60&&last.close<row.ma!);
 const redBreak=!!lastRed&&last.close<midpoint(lastRed.bar);
 const highReversal=candle.bearish||result.formations.m.confirmed;
 const enough=bars.length>=20;
 const holding:'破線警戒'|'減碼警戒'|'續抱觀察'|null=!enough?null:broken.some(row=>row.period===20)||redBreak?'破線警戒':broken.length||highReversal?'減碼警戒':'續抱觀察';
 const shortLines=mas.filter(row=>row.period!==60);
 const defense=shortLines.map(row=>({label:`MA${row.period}`,price:row.ma!,broken:last.close<row.ma!}));
 if(lastRed)defense.push({label:'大量長紅 ½',price:midpoint(lastRed.bar),broken:redBreak});
 const trailing=nearest([...shortLines.map(row=>({label:`MA${row.period}`,price:row.ma!})),
  ...(lastRed?[{label:'大量長紅低點',price:lastRed.bar.low}]:[])],last.close,true);
 const ma20=mas.find(row=>row.period===20)?.ma;
 const plan=enough?entryPlan(bars,supports,resistances,volume,mas[0]?.ma??null,spot,symbol):null;
 const buying=!plan?null:(ma20!=null&&last.close<ma20&&score<0)||score<=-3?'保守看待':
  plan.triggered&&plan.nearEntry&&!plan.noChase&&!highReversal&&score>0&&ma20!=null&&last.close>=ma20&&
  plan.rr!==null&&plan.rr>=minRewardRisk?'偏多關注':'觀望';
 return {bars:bars.length,date:last.date,spot,spotDate,checks,score,support,resistance,plan,buying,holding,defense,trailing,highReversal};
}

export type StockRuleResult=ReturnType<typeof stockRuleDiagnosis>;

/** Keep the signed rule result and express it on a common 0–100 scale for ranking. */
export function stockDecisionScore(result:StockRuleResult,held=false):number|null{
 if(!result||result.bars<20||!Number.isFinite(result.score))return null;
 const holdingOffsets={'續抱觀察':4,'減碼警戒':-4,'破線警戒':-8};
 const holdingOffset=held&&result.holding?holdingOffsets[result.holding]:0;
 // The sum of the individual rules' maximum magnitudes is 18 points.
 return Math.round(Math.max(0,Math.min(100,70+result.score*(30/18)+holdingOffset)));
}
