export type EtfKind='active'|'passive';
export type Completeness='complete'|'partial'|'unavailable';
export type EtfMaster={etfCode:string;etfName:string;issuer:string;kind:EtfKind;listedMarket:'TWSE'|'TPEx';category:string;benchmark:string|null;strategy:string|null;status:'listed';listingDate:string|null;source:string;fetchedAt:string};
export type Holding={id:string;name:string;shares:number;weight:number};
export type FullHoldings={etfCode:string;dataDate:string;source:string;officialSource:string|null;scope:'all-equity-holdings';coverageEvidence:'declared-full-report-count'|'provider-full-components-contract';expectedCount:number|null;reportedEquityWeight:number|null;rows:Holding[];completeness:Completeness;fetchedAt:string};
export type HoldingsPair={etfCode:string;current:FullHoldings;previous:FullHoldings|null};
export const taipeiToday=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});
const dateValid=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s&&s<=taipeiToday();
export function validateUniverse(value:{market:string;rows:EtfMaster[]}){
 if(!['TWSE','TPEx'].includes(value.market)||!value.rows?.length)throw Error('ETF_UNIVERSE_EMPTY');
 const seen=new Set();for(const r of value.rows){if(!/^00\d{2,4}[A-Z]?$/.test(r.etfCode)||seen.has(r.etfCode)||!r.etfName||!r.issuer||!['active','passive'].includes(r.kind)||r.listedMarket!==value.market||r.status!=='listed'||!r.source||r.listingDate&&!dateValid(r.listingDate))throw Error('ETF_MASTER_INVALID');seen.add(r.etfCode)}
}
export function validateHoldings(r:FullHoldings){
 if(!/^00\d{2,4}[A-Z]?$/.test(r.etfCode)||!dateValid(r.dataDate)||!r.source||r.scope!=='all-equity-holdings'||r.completeness!=='complete'||!r.rows?.length)throw Error('ETF_FULL_HOLDINGS_REQUIRED');
 const url=new URL(r.source);if(url.protocol!=='https:')throw Error('ETF_SOURCE_UNVERIFIED');
 if(r.coverageEvidence==='declared-full-report-count'){if(url.hostname!=='www.jojoradar.com'||url.pathname.toUpperCase()!=='/'+r.etfCode)throw Error('ETF_COVERAGE_EVIDENCE_MISSING')}else if(r.coverageEvidence==='provider-full-components-contract'){if(url.origin!=='https://api.fugle.tw'||url.pathname!=='/marketdata/v1.0/stock/ownership/etf-holdings/'+r.etfCode)throw Error('ETF_PROVIDER_CONTRACT_INVALID')}else throw Error('ETF_COVERAGE_EVIDENCE_MISSING');
 const seen=new Set();let weight=0;
 for(const row of r.rows){if(!row.id||!row.name||seen.has(row.id)||!Number.isSafeInteger(row.shares)||row.shares<0||!Number.isFinite(row.weight)||row.weight<0||row.weight>100)throw Error('ETF_HOLDING_INVALID');seen.add(row.id);weight+=row.weight}
 // A provider's documented all-components endpoint, or a report's explicit full row count (plus equity total when disclosed),
 // proves equity coverage. Weight need not be 100%: cash/futures/bonds are not stock holdings.
 if(r.expectedCount===null||r.expectedCount!==r.rows.length)throw Error('ETF_HOLDING_COUNT_MISMATCH');
 if(r.reportedEquityWeight!==null&&Math.abs(weight-r.reportedEquityWeight)>Math.max(.05,r.rows.length*.005+.01))throw Error('ETF_HOLDING_WEIGHT_MISMATCH');
 if(weight>100+Math.max(.05,r.rows.length*.005))throw Error('ETF_HOLDING_WEIGHT_INVALID');
}
export function validatePair(pair:HoldingsPair,old?:HoldingsPair){
 validateHoldings(pair.current);if(pair.etfCode!==pair.current.etfCode)throw Error('ETF_IDENTITY_MISMATCH');
 if(pair.previous){validateHoldings(pair.previous);if(pair.previous.etfCode!==pair.etfCode||pair.previous.dataDate>=pair.current.dataDate)throw Error('ETF_PREVIOUS_DATE_INVALID')}
 if(old){if(pair.current.dataDate<old.current.dataDate)throw Error('ETF_DATE_REGRESSION');if(old.previous&&!pair.previous)throw Error('ETF_PREVIOUS_DOWNGRADE');if(pair.current.dataDate>old.current.dataDate&&(!pair.previous||pair.previous.dataDate<old.current.dataDate))throw Error('ETF_TRUSTED_PREVIOUS_LOST')}
}
export function holdingChanges(pair:HoldingsPair){
 validatePair(pair);if(!pair.previous)return [];
 const current=new Map(pair.current.rows.map(r=>[r.id,r])),previous=new Map(pair.previous.rows.map(r=>[r.id,r]));
 return [...new Set([...current.keys(),...previous.keys()])].map(id=>{const a=current.get(id),b=previous.get(id);return {id,name:a?.name||b!.name,currentWeight:a?.weight??0,previousWeight:b?.weight??0,weightDelta:(a?.weight??0)-(b?.weight??0),currentShares:a?.shares??0,previousShares:b?.shares??0,sharesDelta:(a?.shares??0)-(b?.shares??0)}});
}
export function stockResonance(symbol:string,pairs:{fund:EtfMaster;pair:HoldingsPair;stale?:boolean}[]){
 const funds=pairs.filter(x=>x.pair.previous).flatMap(({fund,pair,stale})=>{const row=holdingChanges(pair).find(r=>r.id===symbol);return row?[{...row,etfCode:fund.etfCode,etfName:fund.etfName,kind:fund.kind,currentDate:pair.current.dataDate,previousDate:pair.previous!.dataDate,stale:!!stale,direction:row.sharesDelta>0?'buy':row.sharesDelta<0?'sell':'unchanged',divergent:row.sharesDelta*row.weightDelta<0}]:[]});
 const period=funds.map(f=>f.previousDate+' → '+f.currentDate).sort((a,b)=>b.slice(-10).localeCompare(a.slice(-10))||b.localeCompare(a))[0]||null,concurrent=funds.filter(f=>f.previousDate+' → '+f.currentDate===period);
 const buyCount=concurrent.filter(f=>f.direction==='buy').length,sellCount=concurrent.filter(f=>f.direction==='sell').length;
 return {symbol,period,funds,buyCount,sellCount,divergentCount:concurrent.filter(f=>f.divergent).length,directionDisagreement:buyCount>0&&sellCount>0,coverage:pairs.length};
}
