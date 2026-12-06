import {verifiedOfficialChange} from './official-change-reference';
import catalog from './data/stocks.json';
import {parseTpexDaily} from './market-daily';
import {priceIntegrity,validDate,latestCompletedDate} from './data-integrity';
export const OTC_ADAPTER_VERSION='otc-market-v2';
const catalogueMarkets=new Map(catalog.stocks.map(s=>[s.id,s.market]));
const universe=new Set(catalog.stocks.filter(s=>s.market==='上櫃'&&/^[1-9]\d{3}$/.test(s.id)).map(s=>s.id));
/** Publisher supplies the market identity; catalogue size is not a verified trading universe. */
export function normalizeOtcMarket(input:unknown){
 if(!Array.isArray(input)||!input.length||input.length>3000)throw Error('OTC_MARKET_ARRAY_INVALID');
 const rows:any[]=[],issues:{symbol:string;reason:string}[]=[],seen=new Set<string>(),dates=new Set<string>();let excluded=0,noTrade=0,unmapped=0;
 for(const raw of input){
  const symbol=String(raw?.SecuritiesCompanyCode??raw?.Code??raw?.['證券代號']??'').trim();
  if(!/^[1-9]\d{3}$/.test(symbol)){excluded++;continue;}
  if(seen.has(symbol))throw Error('OTC_MARKET_DUPLICATE_SYMBOL');seen.add(symbol);
  const parsed=parseTpexDaily([raw])[0];if(!parsed||!validDate(parsed.tradeDate)||parsed.tradeDate>latestCompletedDate())throw Error('OTC_MARKET_DATE_INVALID');dates.add(parsed.tradeDate);
  if(dates.size>1)throw Error('OTC_MARKET_MIXED_DATES');
  if(catalogueMarkets.has(symbol)&&catalogueMarkets.get(symbol)!=='上櫃'){issues.push({symbol,reason:'OTC_MARKET_IDENTITY_CONFLICT'});continue;}
  if(!parsed.name||parsed.name===symbol){issues.push({symbol,reason:'OTC_NAME_UNVERIFIED'});continue;}
  if(!universe.has(symbol))unmapped++;
  if(!Object.hasOwn(raw,'TradingShares')||!Object.hasOwn(raw,'TransactionAmount')){issues.push({symbol,reason:'OTC_UNITS_UNVERIFIED'});continue;}
  if([parsed.open,parsed.high,parsed.low,parsed.close].every(v=>v===null)&&parsed.volume===0&&parsed.turnoverValue===0){noTrade++;issues.push({symbol,reason:'NO_TRADE_OR_SUSPENDED_UNPRICED'});continue;}
  if(!Number.isSafeInteger(parsed.volume)||parsed.volume!<0||!Number.isSafeInteger(parsed.turnoverValue)||parsed.turnoverValue!<0){issues.push({symbol,reason:'OTC_UNITS_INVALID'});continue;}
  try{const {raw:original,...clean}=parsed;const checked=priceIntegrity({...clean,previousClose:null,previousTradeDate:null,change:null,changePercent:null,officialChangeEvidence:{symbol,tradeDate:parsed.tradeDate,source:'TPEx 每日收盤 OpenAPI',field:'Change',close:raw.Close,change:raw.Change}},{symbol,market:'上櫃',tradeDate:parsed.tradeDate});rows.push({...checked,providerChange:verifiedOfficialChange(checked)?.providerChange??null});}
  catch{issues.push({symbol,reason:parsed.volume!>0?'TRADED_OHLC_INVALID':'UNPRICED_OHLC_INVALID'});}
 }
 const date=[...dates][0];if(!date||!rows.length){console.warn(JSON.stringify({event:'otc_market_no_verified_quotes',receivedOrdinaryCount:seen.size,verifiedQuoteCount:0,rejectedCount:issues.length,noTradeCount:noTrade,persisted:false}));throw Error('OTC_MARKET_NO_VERIFIED_QUOTES');}
 const rejectedByReason:Record<string,number>={};for(const i of issues)rejectedByReason[i.reason]=(rejectedByReason[i.reason]||0)+1;
 const excludedReasons:Record<string,number>={UNSUPPORTED_SYMBOL_SCOPE:excluded,...rejectedByReason};
 return {date,rows,sourceRecordCount:input.length,excluded:excludedReasons,coverage:{version:OTC_ADAPTER_VERSION,catalogueCount:universe.size,catalogueIsOfficialTradingUniverse:false,receivedOrdinaryCount:seen.size,verifiedQuoteCount:rows.length,unpricedNoTradeCount:noTrade,invalidCount:issues.length-noTrade,unmappedCatalogueCount:unmapped,missingPreviousCount:rows.filter(r=>r.changeUnavailable).length,verifiedChangeCount:rows.filter(r=>!r.changeUnavailable).length,tradeDate:date,completeness:'partial',rejectedByReason},issues};
}
export function otcCoverage(publication:any,errorCode:string|null=null){
 const rows=publication?.rows||[],ordinary=rows.filter((r:any)=>r.market==='上櫃'&&/^[1-9]\d{3}$/.test(r.symbol));
 const changes=ordinary.filter((r:any)=>r.previousClose>0&&Number.isFinite(r.changePercent)&&(!!verifiedOfficialChange(r)||validDate(r.previousTradeDate)&&r.previousTradeDate<r.tradeDate));
 return {...publication?.coverage,version:OTC_ADAPTER_VERSION,catalogueCount:universe.size,catalogueIsOfficialTradingUniverse:false,receivedOrdinaryCount:publication?.coverage?.receivedOrdinaryCount??null,verifiedQuoteCount:ordinary.length,verifiedChangeCount:changes.length,missingPreviousCount:ordinary.length-changes.length,tradeDate:publication?.date||null,completeness:'partial',lastCheckFailed:!!errorCode,errorCode,failedStockCount:null,fullMarketSuccess:false};
}
