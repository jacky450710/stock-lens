export type MarketBenchmark={date:string;close:number;changePercent:number;ma5:number;ma10:number;ma20:number};
type Averages={close?:number|null;ma5?:number|null;ma10?:number|null;ma20?:number|null};

export function strengthPosition(row:Averages){
 const {close,ma5,ma10,ma20}=row;
 const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0;
 if(!positive(close)||!positive(ma5)||!positive(ma10)||!positive(ma20))return null;
 const lines=[5,10,20].filter((_,i)=>close >= [ma5,ma10,ma20][i]);
 return {tier:lines.length,lines,above5:close>=ma5,bias:close/ma20-1};
}

export function validBenchmark(v:MarketBenchmark|null|undefined,date:string):v is MarketBenchmark{
 return !!v&&v.date===date&&Number.isFinite(v.changePercent)&&!!strengthPosition(v);
}

export function benchmarkFromCloses(history:{date:string;close:number}[],date:string,official?:{date:string;close:number;changePercent?:number|null}|null):MarketBenchmark|null{
 const byDay=new Map(history.filter(r=>r&&r.date<=date&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&Number.isFinite(r.close)&&r.close>0).map(r=>[r.date,r.close]));
 const rows=[...byDay].sort(([a],[b])=>a.localeCompare(b)).slice(-20);
 if(rows.length!==20||rows[19][0]!==date)return null;
 const hasOfficial=official?.date===date&&Number.isFinite(official.close)&&official.close>0;
 const close=hasOfficial?official.close:rows[19][1];
 rows[19][1]=close;
 const mean=(n:number)=>rows.slice(-n).reduce((sum,[,price])=>sum+price,0)/n;
 return {date,close,changePercent:hasOfficial&&Number.isFinite(official.changePercent)?official.changePercent!:(close/rows[18][1]-1)*100,ma5:mean(5),ma10:mean(10),ma20:mean(20)};
}
