import type {Condition,ScreenMetric} from './smart-stock-screen';
import type {TodayQuote,TodayStock} from './today-dashboard-model';

export const focusPresets:{name:string;conditions:Condition[];note:string}[]=[
 {name:'土洋合買強勢',conditions:['foreignBuy','trustBuy','volume'],note:'適合量能升溫時，找外資與投信連續同步加碼的個股。'},
 {name:'強勢突破領漲',conditions:['relativeStrength','ma20','volume'],note:'適合大盤震盪或轉強時，觀察站上月線且放量的相對強勢股。'},
 {name:'低估成長精選',conditions:['cashFountain','yoy','pe'],note:'適合盤勢整理時，找現金流改善、營收成長且本益比較低的公司。'},
 {name:'主力波段追蹤',conditions:['burger','foreignBuy'],note:'適合趨勢延續時，追蹤分 K 均線共振且外資連續加碼的個股。'},
 {name:'高殖利率防禦',conditions:['yield','pb','ma20'],note:'適合波動放大時，觀察殖利率較高、淨值比較低且站上月線的個股。'},
];

type Tone='green'|'yellow'|'red'|'unknown';
type Light={name:string;tone:Tone;reason:string};
const sign=(n:number):Tone=>n>0?'green':n<0?'red':'yellow';
const valid=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const number=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:3});
export function stockHealth(quote?:TodayQuote,stock?:TodayStock,calendar:string[]=[],metric?:ScreenMetric,
 revenue?:Pick<ScreenMetric,'revenueMonth'|'yoy'>):Light[]{
 let chips:Light={name:'籌碼',tone:'unknown',reason:'近 3 個交易日法人資料尚未齊全。'};
 let trend:Light={name:'技術',tone:'unknown',reason:'尚缺同日收盤價或完整 5 日、20 日均線。'};
 let fundamental:Light={name:'基本面',tone:'unknown',reason:'尚無可比較的月營收年增率。'};
 const dates=[...new Set(calendar)].sort().slice(-3);
 if(stock&&dates.length===3){
  const byDate=new Map(stock.days.map(row=>[row.date,row]));
  const flows=dates.map(date=>byDate.get(date));
  if(flows.every(row=>valid(row?.foreign)&&valid(row?.trust))){
   const sum=flows.reduce((n,row)=>n+row!.foreign+row!.trust,0);
   chips={...chips,tone:sign(sum),reason:'截至 '+dates[2]+'，近 3 日外資與投信合計'+
    (sum===0?'持平。':(sum>0?'買超':'賣超')+number.format(Math.abs(sum)/1000)+' 張。')};
  }
 }
 const close=quote?.close;
 if(quote?.date&&metric?.date===quote.date&&valid(close)&&close>0&&
   valid(metric.ma5)&&metric.ma5>0&&valid(metric.ma20)&&metric.ma20>0&&
   (metric.ma5Days??metric.availablePriceDays??0)>=5&&(metric.ma20Days??metric.availablePriceDays??0)>=20){
  const fast=close>=metric.ma5,slow=close>=metric.ma20;
  trend={...trend,tone:fast&&slow?'green':fast||slow?'yellow':'red',
   reason:`${quote.date} 收盤 ${number.format(close)}，${fast?'站上':'低於'} 5 日線 ${number.format(metric.ma5)}、${slow?'站上':'低於'}月線 ${number.format(metric.ma20)}。`};
 }
 if(revenue?.revenueMonth&&/^\d{4}-(0[1-9]|1[0-2])$/.test(revenue.revenueMonth)&&valid(revenue.yoy)){
  const yoy=revenue.yoy;
  fundamental={...fundamental,tone:sign(yoy),reason:revenue.revenueMonth+' 營收'+
   (yoy===0?'與去年同期持平。':(yoy>0?'年增 ':'年減 ')+number.format(Math.abs(yoy))+'%。')};
 }
 return [chips,trend,fundamental];
}
