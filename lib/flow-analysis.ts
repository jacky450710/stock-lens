import type {Bar} from './analysis';

export type ChipRow={date:string;name:string;buy:unknown;sell:unknown};
const groups=[{label:'外資',names:['Foreign_Investor','Foreign_Dealer']},{label:'投信',names:['Investment_Trust']},{label:'自營商',names:['Dealer_self','Dealer_Hedging']}];
const number=(v:unknown)=> typeof v==='number'&&Number.isFinite(v)&&v>=0?v:typeof v==='string'&&/^\d+(\.\d+)?$/.test(v.replaceAll(',',''))?Number(v.replaceAll(',','')):null;
function daily(rows:ChipRow[],date:string){
 const byName=new Map(rows.filter(r=>r.date===date).map(r=>[r.name==='Foreign_Dealer_Self'?'Foreign_Dealer':r.name,r]));
 return groups.map(g=>{const values=g.names.map(name=>{const r=byName.get(name),buy=number(r?.buy),sell=number(r?.sell);return buy===null||sell===null?null:buy-sell});return {label:g.label,net:values.every(v=>v!==null)?values.reduce<number>((s,v)=>s+v!,0):null}});
}
export function hasCompleteChips(rows:ChipRow[],date:string){return daily(rows,date).every(g=>g.net!==null)}
export function analyzeFlow(bars:Bar[],rows:ChipRow[],source:string,now=new Date(),canonicalDays?:any[],verifiedInstitutionalDates?:string[]){
 const canonical=new Map((canonicalDays||[]).map(d=>[d.date,d]));
 const at=(date:string)=>{const d=canonical.get(date);return d?['foreign','trust','dealer'].map((key,i)=>({label:groups[i].label,net:Number.isFinite(d[key])?d[key]:null})):daily(rows,date)};
 const last=bars.at(-1),prev=bars.at(-2),date=last?.date||'',candidateDates=[...new Set([...canonical.keys(),...rows.filter(r=>r.name==='Foreign_Dealer_Self'||groups.some(g=>g.names.includes(r.name))).map(r=>r.date)])].sort().reverse(),latestDate=candidateDates.find(d=>at(d).some(g=>g.net!==null))||null;
 const displayDate=latestDate,investors=displayDate?at(displayDate):at(date),complete=investors.every(g=>g.net!==null),usedLatest=!!(displayDate&&displayDate!==date);
 const net=complete?investors.reduce((s,g)=>s+g.net!,0):null,pct=last&&prev&&prev.close>0?(last.close/prev.close-1)*100:null;
 // A stock's last five stored rows are not evidence of five consecutive market sessions.
 // Only a source-verified institutional calendar may authorize a rolling total.
 const verifiedDates=[...new Set(verifiedInstitutionalDates||[])].filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&d<=String(displayDate)).sort();
 const institutionalPeriods=[5,10,20,30].map(period=>{
  const dates=verifiedDates.slice(-period);
  const calendarVerified=dates.length===period&&dates.at(-1)===displayDate;
  const history=calendarVerified?dates.map(date=>({date,groups:groups.map((g,i)=>({label:g.label,net:Number.isFinite(canonical.get(date)?.[['foreign','trust','dealer'][i]])?canonical.get(date)[['foreign','trust','dealer'][i]]:null}))})):[];
  const investors=groups.map((g,i)=>({label:g.label,net:history.length===period&&history.every(d=>d.groups[i].net!==null)?history.reduce((s,d)=>s+d.groups[i].net!,0):null}));
  const complete=calendarVerified&&investors.every(g=>g.net!==null);
  const total=complete?investors.reduce((sum,g)=>sum+g.net!,0):null;
  return {period,dates:calendarVerified?dates:[],complete,investors,total};
 });
 const five=institutionalPeriods[0],rollingInvestors=five.investors,rolling=five.total;
 let headline=usedLatest?`法人最新資料日 ${displayDate}`:'同日籌碼尚未齊全',advice=usedLatest?'最新法人資料尚未更新到行情日；先顯示最近有效交易日，不以 0 或「未取得」取代。價格與法人日期不同，暫不做價漲／買超的同日因果判讀。':'等待與行情日期一致的完整法人資料，再判讀價量與籌碼。',tone='neutral';
 const taipei=new Date(now.getTime()+8*3600000),provisional=date===taipei.toISOString().slice(0,10)&&(taipei.getUTCHours()*60+taipei.getUTCMinutes()<870);
 if(!complete&&date<taipei.toISOString().slice(0,10)){headline='歷史籌碼擷取或欄位不完整';advice='此日期已過盤後；目前是資料來源連線或欄位缺漏。請重新查詢，缺漏補齊前不產生籌碼方向建議。'}
 if(provisional){headline='盤中行情，等待收盤與籌碼更新';advice='行情可能仍在變動；先觀察價格與量能，不以盤中漲跌推斷法人資金方向。'}
 if(net!==null&&pct!==null&&!provisional&&!usedLatest){
  if(pct>0&&net>0){headline='價漲 × 法人買超，方向一致';advice='上漲與法人買超同向，可觀察量能及壓力突破是否延續；不因買超就追價，仍須符合下方進場條件與風報比。';tone='positive'}
  else if(pct>0&&net<0){headline='價漲 × 法人賣超，留意背離';advice='股價上漲但法人整體減碼，追價宜審慎；觀察能否守住突破價或支撐。';tone='caution'}
  else if(pct<0&&net>0){headline='價跌 × 法人買超，等待止穩';advice='法人買超尚未反映為股價上漲；等待止跌與支撐確認，不單憑買超攤平。';tone='caution'}
  else if(pct<0&&net<0){headline='價跌 × 法人賣超，防守優先';advice='跌價與法人賣超同向，留意支撐失守；已有部位依原停損計畫控管。';tone='caution'}
  else {headline='價格或籌碼中性，等待方向';advice='平盤或法人淨買賣接近平衡，單日資料不足以提供明確方向。'}
 }
 const split=investors[0].net!==null&&investors[1].net!==null&&investors[0].net*investors[1].net<0;
 const status=provisional?'provisional':complete?(usedLatest?'fallback':'complete'):'missing';
 return {date,quoteDate:date,displayDate,usedLatest,latestDate,source,status,candidateDates,investors,latestInvestors:investors,complete,net,pct,rolling,rollingInvestors,rollingVerified:five.complete,historyDates:five.dates,institutionalPeriods,ratio:!usedLatest&&net!==null&&last&&last.volume>0?net/last.volume*100:null,headline,advice,tone,split,provisional};
}
export type FlowAnalysis=ReturnType<typeof analyzeFlow>;
