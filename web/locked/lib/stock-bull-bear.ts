import type {Bar} from './analysis';
import {validDailyBar} from './canonical-daily';
import {validDate} from './data-integrity';
import {recentVolume} from './volume-comparison';
import {aggregateBars,isoWeek} from './timeframes';
import type {StockMarginEstimate} from './nas-institutional-reader';

export type Direction = 'bull' | 'bear';
type Category = 'chips' | 'price';
export type BullBearCondition = {id:string;category:Category;side:Direction;label:string;detail:string};
type Flow = {date:string;symbol?:string;id?:string;market?:string;foreign:number;trust:number;dealer:number;total:number;unit:string};
type DailyBar = Bar & {provisional?:boolean;hasTrade?:boolean;stale?:boolean;symbol?:string;market?:string};
type BullBearInput = {
 symbol:string;market:string;date:string;bars:DailyBar[];historyVerified:boolean;changePercent?:number|null;
 institution?:{generationId?:string;days?:Flow[];calendarDates?:string[];calendarVerified?:boolean};
 margin?:StockMarginEstimate;marginGeneration?:string;
};
const groups = [['foreign','外資'],['trust','投信'],['dealer','自營商']] as const;
const number = new Intl.NumberFormat('zh-TW',{maximumFractionDigits:2});
const lots = new Intl.NumberFormat('zh-TW',{maximumFractionDigits:3,signDisplay:'exceptZero'});
const signed = (n:number, suffix='') => (n>0?'+':'') + number.format(n) + suffix;
const finite = (n:unknown): n is number => typeof n==='number' && Number.isFinite(n);

export function stockBullBear(input:BullBearInput) {
 const {date,market,symbol,institution,margin}=input;
 const conditions:BullBearCondition[]=[];
 function add(id:string,category:Category,signal:number,label:string,detail:string){
  if (finite(signal)&&signal!==0) conditions.push({id,category,side:signal>0?'bull':'bear',label,detail});
 }
 if (!validDate(date)) return conditions;
 const expected=institution?.calendarDates?.filter(d=>d<=date)??[];
 const calendar=institution?.calendarVerified&&expected.at(-1)===date&&
  expected.every((d,i)=>validDate(d)&&(i===0||d>expected[i-1]))?expected:[];
 const flows=new Map<string,Flow>();
 const duplicates=new Set<string>();
 if(institution?.generationId)for(const row of institution.days??[]){
  if(!validDate(row.date)||row.date>date||row.unit!=='shares'||(row.symbol??row.id)!==symbol||row.market!==market||
   ![row.foreign,row.trust,row.dealer,row.total].every(Number.isSafeInteger)||row.foreign+row.trust+row.dealer!==row.total)continue;
  if(flows.has(row.date))duplicates.add(row.date);
  flows.set(row.date,row);
 }
 for(const d of duplicates)flows.delete(d);
 const daily=flows.get(date),lastFive=calendar.slice(-5).map(d=>flows.get(d));
 const lot=(n:number)=>lots.format(n/1000)+' 張';
 if(daily){
  for(const [key,label] of groups){
   const net=daily[key];
   add(key+'-day','chips',net,label+'當日'+(net>0?'買超':'賣超'),lot(net));
   if(lastFive.length===5&&lastFive.every(row=>row!==undefined)){
    const total=lastFive.reduce((sum,row)=>sum+row[key],0);
    add(key+'-5','chips',total,label+'近 5 日'+(total>0?'買超':'賣超'),lot(total));
   }
   let streak=0;
   for(const d of [...calendar].reverse()){
    const row=flows.get(d);
    if(!row||!net||Math.sign(row[key])!==Math.sign(net))break;
    streak++;
   }
   if(streak>=2)add(key+'-run','chips',net,label+(net>0?'連買':'連賣'),`${streak} 個已核對交易日`);
  }
  if(daily.foreign&&Math.sign(daily.foreign)===Math.sign(daily.trust)){
   add('joint','chips',daily.foreign,daily.foreign>0?'外資＋投信同買':'外資＋投信同賣',
    '外資 '+lot(daily.foreign)+' · 投信 '+lot(daily.trust));
  }
 }
 if(margin?.tradeDate===date&&input.marginGeneration&&(!institution?.generationId||input.marginGeneration===institution.generationId)){
  if(Number.isSafeInteger(margin.marginChange)&&margin.marginChange){
   const change=margin.marginChange;
   // Increasing margin leverage is a risk signal; a reduction eases leverage.
   add('margin-change','chips',-change,change>0?'融資餘額增加':'融資餘額下降',signed(change,' 張'));
  }
  const rate=margin.estMaintenance;
  if(margin.marginBalance>0&&finite(rate)&&rate>0&&(rate<166||rate>180)){
   add('maintenance','chips',rate>180?1:-1,rate>180?'融資維持率較穩健':'融資維持率警戒',
    number.format(rate)+'% · 推估');
  }
 }

 if(finite(input.changePercent)&&Math.abs(input.changePercent)>3){
  add('change','price',input.changePercent,input.changePercent>0?'當日漲幅超過 3%':'當日跌幅超過 3%',signed(input.changePercent,'%'));
 }
 if(!input.historyVerified)return conditions;
 const bars=input.bars.filter(row=>!row.provisional&&!row.stale&&row.hasTrade!==false&&row.date<=date&&validDate(row.date)&&validDailyBar(row)&&
  (!row.symbol||row.symbol===symbol)&&(!row.market||row.market===market)).sort((a,b)=>a.date.localeCompare(b.date));
 const last=bars.at(-1);
 if(!last||last.date!==date||new Set(bars.map(b=>b.date)).size!==bars.length)return conditions;

 function window(count:number){
  const rows=bars.slice(-count),sessions=calendar.slice(-count);
  if(rows.length!==count||sessions.some((d,i)=>rows[count-sessions.length+i].date!==d))return [];
  return rows;
 }
 for(const period of [5,10,20,60]){
  const rows=window(period);
  if(!rows.length)continue;
  const avg=rows.reduce((sum,b)=>sum+b.close,0)/period;
  const delta=last.close-avg;
  if(Math.abs(delta)>1e-8)add('ma'+period,'price',delta,(delta>0?'站上 ':'跌破 ')+period+' 日線',
   '收盤 '+number.format(last.close)+' · MA'+period+' '+number.format(avg));
  if(period===20){
   const bias=100*delta/avg;
   if(Math.abs(bias)>5+1e-8)add('bias','price',bias,bias>0?'月線正乖離超過 5%':'月線負乖離超過 5%',signed(bias,'%'));
  }
 }
 if(window(21).length===21){
  const {ratio,count}=recentVolume(last,bars.slice(-21,-1));
  if(count===20&&ratio!==null&&Math.abs(ratio-1)>1e-8){
   add('volume','price',ratio-1,ratio>1?'量高於 20 日均量':'量低於 20 日均量',number.format(ratio)+' 倍 · 前 20 交易日');
  }
 }
 const byDate=new Map(bars.map(row=>[row.date,row]));
 for(const [frame,label] of [['week','週 K'],['month','月 K']] as const){
  const periodKey=frame==='week'?isoWeek:(d:string)=>d.slice(0,7);
  const periods=[...new Set(calendar.map(periodKey))];
  // The first and current bucket may be partial; use only fully covered prior periods.
  let count=0,trend=0,through='';
  for(const key of periods.slice(1,-1).reverse()){
   const rows=calendar.filter(d=>periodKey(d)===key).map(d=>byDate.get(d));
   if(!rows.every(row=>row!==undefined))break;
   const candle=aggregateBars(rows,frame)[0];
   if(!candle)break;
   const sign=Math.sign(candle.close-candle.open);
   if(!sign||(trend&&sign!==trend))break;
   if(!trend){trend=sign;through=candle.date;}
   count++;
  }
  if(count>=2)add(frame+'-run','price',trend,label+(trend>0?'連紅':'連黑'),`${count} 根已完成 K · 至 ${through}`);
 }
 return conditions;
}
