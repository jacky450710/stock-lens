import {officialContractValid} from './etf-source-contract';
export type EtfKind='active'|'passive';
export type Completeness='complete'|'partial'|'unavailable';
export type EtfMaster={etfCode:string;etfName:string;issuer:string;kind:EtfKind;listedMarket:'TWSE'|'TPEx';category:string;benchmark:string|null;strategy:string|null;status:'listed';listingDate:string|null;source:string;fetchedAt:string};
export type Holding={id:string;name:string;shares:number;weight:number;etfCode?:string;etfName?:string;holdingSymbol?:string;holdingName?:string;disclosureDate?:string;source?:string;fetchedAt?:string;completeness?:Completeness};
export type FullHoldings={etfCode:string;dataDate:string;source:string;officialSource:string|null;scope:'all-equity-holdings';coverageEvidence:'declared-full-report-count'|'provider-full-components-contract'|'publisher-full-table-contract'|'issuer-full-holdings-contract';issuerAdapter?:string;dateEvidence?:string;disclosureDate?:string;expectedCount:number|null;reportedEquityWeight:number|null;rows:Holding[];completeness:Completeness;fetchedAt:string};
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
 if(r.coverageEvidence==='declared-full-report-count'){if(url.hostname!=='www.jojoradar.com'||url.pathname.toUpperCase()!=='/'+r.etfCode)throw Error('ETF_COVERAGE_EVIDENCE_MISSING')}else if(r.coverageEvidence==='provider-full-components-contract'){if(url.origin!=='https://api.fugle.tw'||url.pathname!=='/marketdata/v1.0/stock/ownership/etf-holdings/'+r.etfCode)throw Error('ETF_PROVIDER_CONTRACT_INVALID')}else if(r.coverageEvidence==='publisher-full-table-contract'){if(url.hostname!=='www.moneydj.com'||url.pathname.toLowerCase()!=='/etf/x/basic/basic0007b.xdjhtm'||url.searchParams.get('etfid')?.toUpperCase()!==r.etfCode+'.TW')throw Error('ETF_FULL_TABLE_CONTRACT_INVALID')}else if(r.coverageEvidence==='issuer-full-holdings-contract'){if(!officialContractValid(r.issuerAdapter||'',r.source,r.etfCode))throw Error('ETF_OFFICIAL_CONTRACT_INVALID')}else throw Error('ETF_COVERAGE_EVIDENCE_MISSING');
 if(r.issuerAdapter==='capital'&&r.dateEvidence!=='pcf-asof-with-verified-stock-disclosure')throw Error('ETF_LEGACY_HOLDINGS_DATE_UNVERIFIED');
 const seen=new Set();let weight=0;
 for(const row of r.rows){if(!/^[A-Z0-9][A-Z0-9.\-]{0,19}$/.test(row.id)||!row.name||seen.has(row.id)||!Number.isSafeInteger(row.shares)||row.shares<0||!Number.isFinite(row.weight)||row.weight<0||row.weight>100)throw Error('ETF_HOLDING_INVALID');seen.add(row.id);weight+=row.weight}
 // A provider's documented all-components endpoint, or a report's explicit full row count (plus equity total when disclosed),
 // proves equity coverage. Weight need not be 100%: cash/futures/bonds are not stock holdings.
 if(r.expectedCount===null||r.expectedCount!==r.rows.length)throw Error('ETF_HOLDING_COUNT_MISMATCH');
 if(r.reportedEquityWeight!==null&&Math.abs(weight-r.reportedEquityWeight)>Math.max(.05,r.rows.length*.005+.01))throw Error('ETF_HOLDING_WEIGHT_MISMATCH');
 if(weight>100+Math.max(.05,r.rows.length*.005))throw Error('ETF_HOLDING_WEIGHT_INVALID');
}
export function validatePair(pair:HoldingsPair,old?:HoldingsPair){
 if(old){try{validateHoldings(old.current);if(old.previous)validateHoldings(old.previous)}catch{old=undefined}}
 validateHoldings(pair.current);if(pair.etfCode!==pair.current.etfCode)throw Error('ETF_IDENTITY_MISMATCH');
 if(pair.previous){validateHoldings(pair.previous);if(pair.previous.etfCode!==pair.etfCode||pair.previous.dataDate>=pair.current.dataDate)throw Error('ETF_PREVIOUS_DATE_INVALID')}
 if(old){if(pair.current.dataDate<old.current.dataDate)throw Error('ETF_DATE_REGRESSION');if(old.previous&&!pair.previous)throw Error('ETF_PREVIOUS_DOWNGRADE');if(pair.current.dataDate>old.current.dataDate&&(!pair.previous||pair.previous.dataDate<old.current.dataDate))throw Error('ETF_TRUSTED_PREVIOUS_LOST')}
}
export type ShareAction={date:string;kind:string;shareMultiplier?:number;source:string;revision:string};
export type ActionCoverage={start:string;end:string;verified:boolean;actions:ShareAction[]};
export type EtfPairEntry={fund:EtfMaster;pair:HoldingsPair;stale?:boolean;actions?:Record<string,ActionCoverage>};
export function holdingChanges(pair:HoldingsPair,coverage:Record<string,ActionCoverage>={}){
 validatePair(pair);if(!pair.previous)return [];
 const current=new Map(pair.current.rows.map(r=>[r.id,r])),previous=new Map(pair.previous.rows.map(r=>[r.id,r]));
 return [...new Set([...current.keys(),...previous.keys()])].map(id=>{
  const a=current.get(id),b=previous.get(id),c=coverage[id];
  const events=c?.actions.filter(e=>e.date>pair.previous!.dataDate&&e.date<=pair.current.dataDate)||[];
  const verified=!!c?.verified&&c.start<=pair.previous!.dataDate&&c.end>=pair.current.dataDate;
  let multiplier=1,unresolved=!verified;
  for(const e of events){if(e.kind==='cash_dividend')continue;if(c?.verified&&e.source&&e.revision&&Number.isFinite(e.shareMultiplier)&&e.shareMultiplier!>0)multiplier*=e.shareMultiplier!;else unresolved=true}
  const rawSharesDelta=(a?.shares??0)-(b?.shares??0),adjustedPreviousShares=(b?.shares??0)*multiplier,rawDifference=(a?.shares??0)-adjustedPreviousShares,sharesDelta=Math.abs(rawDifference)<1e-6?0:rawDifference;
  return {id,name:a?.name||b!.name,currentWeight:a?.weight??0,previousWeight:b?.weight??0,weightDelta:(a?.weight??0)-(b?.weight??0),currentShares:a?.shares??0,previousShares:b?.shares??0,adjustedPreviousShares,rawSharesDelta,sharesDelta,
   position:!b?'new':!a?'removed':'existing',direction:unresolved?'unverified':sharesDelta>0?'buy':sharesDelta<0?'sell':'unchanged',
   adjustmentStatus:unresolved?'unresolved':multiplier!==1?'adjusted':verified?'verified-no-share-action':'unverified',
   comparable:!unresolved,shareMultiplier:multiplier};
 });
}
export function stockResonance(symbol:string,pairs:EtfPairEntry[]){
 const funds=pairs.filter(x=>x.pair.previous).flatMap(({fund,pair,stale,actions})=>{const row=holdingChanges(pair,actions).find(r=>r.id===symbol);return row?[{...row,etfCode:fund.etfCode,etfName:fund.etfName,kind:fund.kind,currentDate:pair.current.dataDate,previousDate:pair.previous!.dataDate,stale:!!stale,divergent:row.sharesDelta*row.weightDelta<0}]:[]});
 const period=funds.map(f=>f.previousDate+' → '+f.currentDate).sort((a,b)=>b.slice(-10).localeCompare(a.slice(-10))||b.localeCompare(a))[0]||null,concurrent=funds.filter(f=>f.previousDate+' → '+f.currentDate===period&&f.comparable);
 const buyCount=concurrent.filter(f=>f.direction==='buy').length,sellCount=concurrent.filter(f=>f.direction==='sell').length;
 return {symbol,period,funds,buyCount,sellCount,divergentCount:concurrent.filter(f=>f.divergent).length,directionDisagreement:buyCount>0&&sellCount>0,coverage:pairs.length};
}
