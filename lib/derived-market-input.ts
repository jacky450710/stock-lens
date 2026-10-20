/** Ordinary-equity aggregation only; raw official snapshots remain untouched. */
export function derivedMarketInput(snapshot:any,market:'TWSE'|'TPEx'){
 if(!snapshot)return {rows:[],evidence:{market,inputCount:0,acceptedCount:0,excludedOutOfScope:0,duplicateCount:0,dates:[],status:'missing'}};
 if(snapshot.validation?.valid===false||snapshot.validation?.publicationFailed===true)throw Error('DERIVED_INPUT_VALIDATION_FAILED');
 if(!Array.isArray(snapshot.rows)||!/^\d{4}-\d{2}-\d{2}$/.test(snapshot.tradeDate||''))throw Error('DERIVED_PRICE_SCHEMA_INVALID');
 const unique=new Map<string,any>(),dates=new Set<string>(),symbolLengths:Record<string,number>={};let excludedOutOfScope=0,duplicateCount=0;
 const fields=['symbol','name','market','tradeDate','date','open','high','low','close','volume','turnoverValue','previousClose','previousTradeDate','change','changePercent','source'];
 const canonical=(row:any)=>JSON.stringify(fields.map(k=>row[k]??null));
 for(const row of snapshot.rows){
  if(!row||typeof row.symbol!=='string')throw Error('DERIVED_PRICE_SYMBOL_INVALID');
  symbolLengths[String(row.symbol.length)]=(symbolLengths[String(row.symbol.length)]||0)+1;
  const date=row.tradeDate||row.date;dates.add(date);
  if(date!==snapshot.tradeDate||(row.date&&row.date!==date))throw Error('DERIVED_PRICE_DATE_MISMATCH');
  if(row.market&&!(market==='TWSE'?['TWSE','上市']:['TPEx','上櫃']).includes(row.market))throw Error('DERIVED_PRICE_MARKET_MISMATCH');
  // Existing stock-only institutional analysis uses non-zero four-digit codes.
  // Warrants/ETF/ETN/preferred variants stay in official source snapshots, not
  // this ordinary-equity institutional summary. No quantity-based truncation.
  if(!/^[1-9]\d{3}$/.test(row.symbol)){excludedOutOfScope++;continue;}
  const previous=unique.get(row.symbol);
  if(previous){if(canonical(previous)!==canonical(row))throw Error('DERIVED_DUPLICATE_PRICE_CONFLICT');duplicateCount++;continue;}
  unique.set(row.symbol,row);
 }
 const rows=[...unique.values()].sort((a,b)=>a.symbol.localeCompare(b.symbol));
 return {rows,evidence:{market,tradeDate:snapshot.tradeDate,source:snapshot.source||null,inputCount:snapshot.rows.length,acceptedCount:rows.length,excludedOutOfScope,duplicateCount,dates:[...dates].sort(),status:'prepared-not-published',scope:'ordinary-equities-nonzero-four-digit',symbolLengths,provenance:snapshot._derivedProvenance||null}};
}
