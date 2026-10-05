export type SnapshotInvestor='total'|'foreign'|'trust'|'dealer';
type Row={id:string;name:string;industry:string;majorIndustry?:string;fundTheme?:string;segment?:string;classificationConfidence?:'High'|'Medium'|'Low';foreign:number;trust:number;dealer:number;total:number;close?:number|null;volume?:number|null;turnover?:number|null};
type Day={date:string;rows:Row[]};
export type SectorSnapshot={name:string;major:string;theme:string;netAmount:number;turnover:number;strength:number;acceleration:number;breadth:number;positive:number;count:number;activity:number;flows:Record<SnapshotInvestor,number>};
export type SectorSnapshotFrame={date:string;period:number;kind:SnapshotInvestor;sectors:SectorSnapshot[];byMarket?:{twse:SectorSnapshot[];tpex:SectorSnapshot[]}};
const kinds:SnapshotInvestor[]=['total','foreign','trust','dealer'];
const hierarchy=(r:Row)=>r.classificationConfidence==='Low'?{major:'其他／待分類',theme:'待分類',segment:'待分類'}:({major:r.majorIndustry||r.industry.split('／')[0]||'其他',theme:r.fundTheme||r.industry.split('／')[0]||'其他',segment:r.segment||r.industry.split('／').slice(1).join('／')||r.industry});
const price=(r:Row)=>Number(r.close)||0;
const turnover=(r:Row)=>Number(r.turnover)||(Number(r.volume)||0)*price(r);

function aggregate(days:Day[],end:number,period:number,kind:SnapshotInvestor){
 const picked=days.slice(Math.max(0,end-period+1),end+1),members=new Map<string,{row:Row;net:number;flows:Record<SnapshotInvestor,number>;amount:number;turnover:number}>();
 for(const day of picked)for(const r of day.rows){const old=members.get(r.id)||{row:r,net:0,flows:{total:0,foreign:0,trust:0,dealer:0},amount:0,turnover:0};old.row=r;old.net+=Number(r[kind])||0;for(const k of kinds)old.flows[k]+=Number(r[k])||0;old.amount+=(Number(r[kind])||0)*price(r);old.turnover+=turnover(r);members.set(r.id,old)}
 const groups=new Map<string,{major:string;theme:string;members:typeof members}>();
 for(const m of members.values()){const h=hierarchy(m.row),group=groups.get(h.segment)||{major:h.major,theme:h.theme,members:new Map()};group.members.set(m.row.id,m);groups.set(h.segment,group)}
 return [...groups].map(([name,g])=>{const ms=[...g.members.values()],netAmount=ms.reduce((s,m)=>s+m.amount,0)/1e8,totalTurnover=ms.reduce((s,m)=>s+m.turnover,0)/1e8,positive=ms.filter(m=>m.net>0).length,count=ms.filter(m=>m.net!==0).length,breadth=count?positive/count*100:0,strength=totalTurnover?netAmount/totalTurnover*100:0,flows={total:0,foreign:0,trust:0,dealer:0};for(const m of ms)for(const k of kinds)flows[k]+=m.flows[k];return{name,major:g.major,theme:g.theme,netAmount,turnover:totalTurnover,strength,acceleration:0,breadth,positive,count,activity:Math.log1p(totalTurnover),flows}});
}

export function buildSectorSnapshots(input:Day[]):SectorSnapshotFrame[]{
 // Up to 30 independently verified days per exchange: their date union may be 60.
 const days=[...input].sort((a,b)=>a.date.localeCompare(b.date)).slice(-60),daily=new Map<string,Map<string,number>>(),frames:SectorSnapshotFrame[]=[];
 for(const kind of kinds)for(let end=0;end<days.length;end++){const day=aggregate(days,end,1,kind);daily.set(`${kind}:${end}`,new Map(day.map(s=>[s.name,s.strength])))}
 for(let end=0;end<days.length;end++)for(const kind of kinds){const sectors=aggregate(days,end,1,kind),avg=(name:string,from:number,to:number)=>{const values=[] as number[];for(let i=Math.max(0,from);i<=Math.min(end,to);i++){const value=daily.get(`${kind}:${i}`)?.get(name);if(value!==undefined)values.push(value)}return values.length?values.reduce((a,b)=>a+b,0)/values.length:0};for(const sector of sectors)sector.acceleration=avg(sector.name,end-4,end)-avg(sector.name,end-9,end-5);frames.push({date:days[end].date,period:1,kind,sectors,byMarket:{twse:aggregate([{...days[end],rows:days[end].rows.filter((r:any)=>r.market!=='上櫃')}],0,1,kind),tpex:aggregate([{...days[end],rows:days[end].rows.filter((r:any)=>r.market==='上櫃')}],0,1,kind)}})}
 return frames;
}
