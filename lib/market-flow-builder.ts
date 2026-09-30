import {readClassifiedFlow} from './classified-flow-cache';
import {readSnapshot} from './server-snapshot';
import {latestInstitutionalDay} from './institutional-latest';
import {classifyStock,CLASSIFICATION_VERSION} from './market-themes';
import {MARKET_RECORD_VERSION} from './canonical-market';
import type {ParsedDailyMarket} from './market-daily';

/** Existing Flow shape, projected from complete canonical prices, never another price fetch. */
export async function buildMarketFlowFromDaily(input:{date:string;twse:{rows:ParsedDailyMarket[]};tpex:ParsedDailyMarket[];storedOnly?:boolean}){
 const institutional=async(market:'TWSE'|'TPEx')=>input.storedOnly?(await readSnapshot<NonNullable<Awaited<ReturnType<typeof latestInstitutionalDay>>>>(`institutional-latest-daily:${market}`))?.data||null:latestInstitutionalDay(market);
 const [previous,twse,tpex]=await Promise.all([readClassifiedFlow('summary'),institutional('TWSE'),institutional('TPEx')]);
 const cached=new Map<string,any>((previous?.data?.rows||[]).map((r:any)=>[r.id,r]));
 const twInst=new Map((twse?.rows||[]).map(r=>[r.id,r])),tpInst=new Map((tpex?.rows||[]).map(r=>[r.id,r]));
 const fetchedAt=new Date().toISOString();
 const project=(prices:ParsedDailyMarket[],market:string,inst:typeof twInst,instDate:string|null)=>prices.map(p=>{
  const old=cached.get(p.symbol),x=old||classifyStock(p.symbol),r=inst.get(p.symbol);
  const industry=old?.industry||(x.subSector==='待分類'?'其他／待分類':`${x.theme}／${x.subSector}`);
  return {...old,id:p.symbol,name:p.name,industry,majorIndustry:x.majorIndustry||x.primarySector,
   fundTheme:x.fundTheme||x.theme,segment:x.segment||x.subSector,primarySector:x.primarySector,theme:x.theme,
   subSector:x.subSector,tags:x.tags||[],classificationSource:x.classificationSource,
   classificationConfidence:x.classificationConfidence,lastVerified:x.lastVerified,market,
   foreign:r?.foreign??null,trust:r?.trust??null,dealer:r?.dealer??null,total:r?.total??null,
   institutionalDataDate:r?instDate:null,tradeDate:p.tradeDate,priceDataDate:p.tradeDate,
   open:p.open,high:p.high,low:p.low,close:p.close,previousClose:p.previousClose,change:p.change,
   changePct:p.changePercent,volume:p.volume,turnover:p.turnoverValue,
   foreignStreak:r?Math.sign(r.foreign):null,trustStreak:r?Math.sign(r.trust):null};
 });
 const twRows=project(input.twse.rows,'上市',twInst,twse?.date||null),tpRows=project(input.tpex,'上櫃',tpInst,tpex?.date||null);
 // Preserve the existing absolute-net display order; unknown institutional values sort last.
 const rows=[...twRows,...tpRows].sort((a,b)=>(b.total===null?-1:Math.abs(b.total))-(a.total===null?-1:Math.abs(a.total)));
 const institutionalDate=twse?.date&&twse.date===tpex?.date?twse.date:null;
 return {...previous?.data,date:input.date,marketDate:input.date,institutionalDate,tpexDate:tpex?.date||null,
  latestOfficialInstitutionalDate:twse?.date||null,latestOfficialTpexInstitutionalDate:tpex?.date||null,
  rows,count:rows.length,twseCount:twRows.length,tpexCount:tpRows.length,
  replay:institutionalDate===input.date?[{date:input.date,rows:rows.filter(r=>r.institutionalDataDate===input.date)}]:[],
  sectorFrames:[],historyDays:institutionalDate?1:0,historyDates:institutionalDate?[institutionalDate]:[],historyComplete:false,
  anomalies:[],status:'ready',requestedDate:input.date,latestOfficialDate:input.date,sourceLatestDate:input.date,
  parsedLatestDate:input.date,tpexSourceLatestDate:input.date,checkedAt:fetchedAt,fetchedAt,rawFetchedAt:fetchedAt,
  cacheVersion:MARKET_RECORD_VERSION,classificationVersion:CLASSIFICATION_VERSION,cacheStatus:'snapshot',
  source:'TWSE＋TPEx 官方每日收盤；既有 canonical daily 法人',marketDebug:[]};
}
