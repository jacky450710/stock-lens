import {sectorPeriod,type TodaySnapshot,type TodayStock} from './today-dashboard-model';
/** Latest date held by a strict majority of distinct observed stocks. Never require quotes or all markets. */
export function observedTradeDate(counts:Map<string,number>,total:number,fallback:string){
 const entries=[...counts].filter(([,n])=>n>0).sort(([a],[b])=>b.localeCompare(a));
 const majority=entries.find(([,n])=>n>total/2),best=Math.max(0,...entries.map(([,n])=>n));
 const selected=majority||entries.find(([,n])=>n===best),date=selected?.[0]||fallback,covered=selected?.[1]||0;
 return {date,covered,total,complete:total>0&&covered===total,majority:!!majority};
}
export function dashboardBaseline(snapshot:TodaySnapshot,stocks:TodayStock[]){
 const unique=new Map(stocks.filter(s=>s.days.length).map(s=>[s.market+':'+s.symbol,s])),counts=new Map<string,number>();
 for(const stock of unique.values())for(const date of new Set(stock.days.map(d=>d.date)))counts.set(date,(counts.get(date)||0)+1);
 return observedTradeDate(counts,unique.size,snapshot.date);
}
export function dashboardPriceDates(snapshot:TodaySnapshot){return [...new Set(snapshot.quotes.map(q=>q.date).filter(Boolean))].sort().join('／')||snapshot.quoteDate||snapshot.date;}
export function dashboardNotes(snapshot:TodaySnapshot){
 const money=(n:number)=>`${n>=0?'+':'-'}${(Math.abs(n)/1e8).toFixed(1)}億`,notes:{tag:string;text:string}[]=[],rows=snapshot.sectors.flatMap(s=>{
  const days=s.daily.filter(d=>d.date<=snapshot.date&&d.amount!==null).sort((a,b)=>a.date.localeCompare(b.date)),last=days.at(-1);if(!last||last.date!==snapshot.date)return [];
  return [{...s,days,last,amount:last.amount!}];});
 for(const row of [...rows].sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount))){
  let streak=0;for(const d of [...row.days].reverse()){if(!d.complete||!d.amount||Math.sign(d.amount)!==Math.sign(row.amount))break;streak++;}
  const five=sectorPeriod(row,5,snapshot.date,snapshot.calendar);
  if(streak>=20&&five.amount!==null)notes.push({tag:'連買連賣',text:`${row.name}連 ${streak} 日${row.amount>0?'買超':'賣超'}，近 5 日合計 ${money(five.amount)}。`});
  const prior=row.days.slice(-21,-1);if(prior.length===20&&prior.every(d=>d.complete)){const avg=prior.reduce((n,d)=>n+Math.abs(d.amount!),0)/20;if(avg>0&&Math.abs(row.amount)>=avg*1.5)notes.push({tag:'跟平時比',text:`${row.name}今天${row.amount>0?'買超':'賣超'} ${money(row.amount)}，約為前 20 日平均淨額規模的 ${(Math.abs(row.amount)/avg).toFixed(1)} 倍。`});}
  const four=row.days.slice(-5,-1);if(four.length===4&&four.every(d=>d.complete)){const amount=four.reduce((n,d)=>n+d.amount!,0);if(amount*row.amount<0)notes.push({tag:'買賣換邊',text:`${row.name}今天${row.amount>0?'買超':'賣超'} ${money(row.amount)}，前 4 日合計${amount>0?'買超':'賣超'} ${money(amount)}。`});}
 }
 for(const positive of [true,false]){if(notes.length>=3)break;const top=rows.filter(s=>positive?s.amount>0:s.amount<0).sort((a,b)=>positive?b.amount-a.amount:a.amount-b.amount).slice(0,3);if(top.length)notes.push({tag:positive?'流入焦點':'流出焦點',text:top.map(s=>`${s.name} ${money(s.amount)}${s.last.complete?'':'（已知小計）'}`).join('、')+'。'});}
 if(notes.length<3){const comparisons=rows.flatMap(s=>{const prior=s.days.slice(-21,-1);if(prior.length!==20)return [];const avg=prior.reduce((n,d)=>n+Math.abs(d.amount!),0)/20;return avg>0?[{name:s.name,amount:s.amount,ratio:Math.abs(s.amount)/avg}]:[];}).sort((a,b)=>b.ratio-a.ratio);if(comparisons[0]){const r=comparisons[0];notes.push({tag:'相對均值',text:`${r.name}淨額 ${money(r.amount)}，為前 20 日平均規模的 ${r.ratio.toFixed(1)} 倍。`});}}
 return notes.slice(0,3);
}
