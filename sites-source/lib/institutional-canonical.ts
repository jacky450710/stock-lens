import {canonicalInstitutionalDays,institutionalAnomaly,ANOMALY_VERSION,anomalyLevel,type InstitutionalDay} from './institutional-anomaly';

const number=(v:unknown):number|null=>{if(v===null||v===undefined||v==='')return null;const n=Number(String(v).replaceAll(',',''));return Number.isFinite(n)?n:null};
export function institutionalShares(value:unknown,unit:'shares'|'lots'){const n=number(value);return n===null?null:n*(unit==='lots'?1000:1)}

/** FinMind and official toChipRows both supply shares. Never reuse another day's market volume. */
export function canonicalFromStock(data:any){
 const symbol=String(data.id).trim(),barMap=new Map<string,any>((data.bars||[]).map((b:any)=>[b.date,b]));
 const dates=new Map<string,Map<string,any>>();
 for(const c of data.chips||[]){
  if(c.stock_id&&String(c.stock_id)!==symbol)continue;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(c.date))continue;
  const rows=dates.get(c.date)||new Map(),old=rows.get(c.name);
  rows.set(c.name,old&&(number(old.buy)!==number(c.buy)||number(old.sell)!==number(c.sell))?{buy:null,sell:null}:c);dates.set(c.date,rows);
 }
 const series:InstitutionalDay[]=[...dates].map(([date,rows])=>{
  const sum=(names:string[])=>{let total=0;for(const name of names){const c=rows.get(name),buy=number(c?.buy),sell=number(c?.sell);const net=number(c?.canonicalNet);if(net!==null){total+=net;continue}if(buy===null||sell===null)return null;total+=buy-sell}return total};
  const bar=barMap.get(date);
  // FinMind's documented foreign-dealer enum differs from our official adapter.
  const foreignDealer=rows.has('Foreign_Dealer_Self')?'Foreign_Dealer_Self':'Foreign_Dealer';
  const officialForeign=number(rows.get('Foreign_Investor')?.canonicalForeignNet);
  return {date,foreign:officialForeign??sum(['Foreign_Investor',foreignDealer]),trust:sum(['Investment_Trust']),dealer:sum(['Dealer_self','Dealer_Hedging']),volume:number(bar?.volume),turnoverValue:number(bar?.turnoverValue)};
 });
 const days=canonicalInstitutionalDays(series),latest=days.at(-1),anomaly=institutionalAnomaly(days);
 return {symbol,name:data.name,market:data.market,priceDataDate:data.priceDataDate??data.bars?.at(-1)?.date??null,institutionalDataDate:latest?.date??null,source:data.chipDiagnostics?.source??'未取得',fetchedAt:data.fetchedAt??null,shareUnit:'shares',currency:'TWD',days,anomaly};
}
export function anomalySnapshotFromStock(data:any){
 const c=canonicalFromStock(data),last=c.days.at(-1),anomaly=c.anomaly;
 const records=(['foreign','trust','dealer','total'] as const).map(institution=>{
  const a=anomaly[institution]!;
  return {symbol:c.symbol,name:c.name,market:c.market,tradeDate:c.institutionalDataDate,institution,foreignNet:last?.foreign??null,trustNet:last?.trust??null,dealerNet:last?.dealer??null,totalInstitutionNet:last?.total??null,volume:last?.volume??null,turnoverValue:last?.turnoverValue??null,source:c.source,fetchedAt:c.fetchedAt,status:a.status,direction:a.direction.toUpperCase(),netBuySell:a.net,historicalMean:a.historicalMean??null,historicalStd:a.historicalStd??null,historyCount:a.historyCount??0,zScore:a.zScore,participation:a.participationRate,continuity:{...a.continuity5D,sameDirectionDays:a.sameDirectionDays??null},acceleration:a.acceleration,accelerationState:a.accelerationState,liquidityScore:a.liquidityConfirmation,components:a.components,anomalyScore:a.score,anomalyLevel:anomalyLevel(a.score)};
 });
 return {version:ANOMALY_VERSION,generatedAt:new Date().toISOString(),tradeDate:c.institutionalDataDate,priceDataDate:c.priceDataDate,records,anomaly,canonicalDays:c.days,symbol:c.symbol,name:c.name,market:c.market};
}
