import {isStockSymbol} from './catalog';
import {verifiedMisReference} from './provider-reference';
import {verifiedOfficialChange} from './official-change-reference';
/** Shared, provider-independent validation. No invalid generation becomes a D1 snapshot. */
export const INTEGRITY_VERSION = 'integrity-v1';
export const numberOrNull = (v:unknown):number|null => {
  if(v===null||v===undefined||String(v).trim()===''||/^[-—]+$/.test(String(v)))return null;
  const n=Number(String(v).replaceAll(',','').replace(/[−－]/g,'-'));return Number.isFinite(n)?n:null;
};
export function validDate(date:string){return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date}
export function latestCompletedDate(now=new Date()){
  const d=new Date(now.getTime()+8*3600000);
  if(d.getUTCHours()*60+d.getUTCMinutes()<870)d.setUTCDate(d.getUTCDate()-1);
  while([0,6].includes(d.getUTCDay()))d.setUTCDate(d.getUTCDate()-1);
  return d.toISOString().slice(0,10);
}
export const sourcePriority=(source:unknown)=>/^(TWSE|TPEx|MOPS|證交所|櫃買)/i.test(String(source||''))?2:1;
export function priceIntegrity(input:any,expected:{symbol?:string;market?:string;tradeDate?:string;previousTradeDate?:string;now?:Date}={}){
  const symbol=String(input.symbol||input.id||''),market=String(input.market||''),tradeDate=String(input.tradeDate||input.date||'');
  if(!isStockSymbol(symbol)||expected.symbol&&symbol!==expected.symbol)throw Error('PRICE_SYMBOL_MISMATCH');
  if(!['上市','上櫃','TWSE','TPEx'].includes(market)||expected.market&&market!==expected.market)throw Error('PRICE_MARKET_MISMATCH');
  if(!validDate(tradeDate)||tradeDate>latestCompletedDate(expected.now)||expected.tradeDate&&tradeDate!==expected.tradeDate)throw Error('PRICE_DATE_MISMATCH');
  const [open,high,low,close,volume]=['open','high','low','close','volume'].map(k=>numberOrNull(input[k]));
  if([open,high,low,close,volume].some(n=>n===null)||open!<=0||close!<=0||low!<=0||high!<Math.max(open!,close!)||low!>Math.min(open!,close!)||volume!<0)throw Error('PRICE_OHLCV_INVALID');
  const previousClose=numberOrNull(input.previousClose),previousTradeDate=input.previousTradeDate||null;
  if(previousTradeDate&&(!validDate(previousTradeDate)||previousTradeDate>=tradeDate))throw Error('PRICE_PREVIOUS_DATE_MISMATCH');
  if(expected.previousTradeDate&&previousTradeDate!==expected.previousTradeDate)throw Error('PRICE_PREVIOUS_DATE_MISMATCH');
  // An undated provider reference is not proof of the previous trading session.
  const official=verifiedOfficialChange({...input,symbol,market,tradeDate,close})||verifiedMisReference({...input,symbol,market,tradeDate,close});
  const previous=official?.reference??(previousClose!==null&&previousClose>0&&previousTradeDate?previousClose:null);
  const change=official?.change??(previous===null?null:close!-previous),changePercent=official?.percent??(previous===null?null:change!/previous*100);
  const issues:string[]=[];
  if(numberOrNull(input.change)!==null&&change!==null&&Math.abs(Number(input.change)-change)>1e-6)issues.push('PROVIDER_CHANGE_MISMATCH');
  const providedPct=numberOrNull(input.changePercent??input.changePct);
  if(providedPct!==null&&changePercent!==null&&Math.abs(providedPct-changePercent)>.005)issues.push('PROVIDER_PERCENT_MISMATCH');
  return {...input,...(official||{}),symbol,market,tradeDate,date:tradeDate,open,high,low,close,volume,previousClose:previous,previousTradeDate:official?null:previous===null?null:previousTradeDate,change,changePercent,changePct:changePercent,changeUnavailable:previous===null,integrityVersion:INTEGRITY_VERSION,integrityIssues:[...(input.integrityIssues||[]),...issues]};
}
export function assertSnapshotIntegrity(key:string,data:any,dataDate:string|null,previous:any){
  const market=key.startsWith('market-heatmap:')||key.startsWith('market-flow:');
  const stock=/^stock:\d{4,6}$/.test(key);
  if(!stock&&!market&&!key.startsWith('official-price-day:'))return;
  if(previous?.dataDate&&dataDate&&dataDate<previous.dataDate)throw Error('STALE_PRICE_SNAPSHOT_REJECTED');
  const rows=stock?data.bars:market?(data.stocks||data.rows):data.rows;
  if(!Array.isArray(rows)||!rows.length)throw Error('PRICE_SNAPSHOT_EMPTY');
  const ids=new Set<string>();
  const oldRows=previous?.data?.bars||previous?.data?.stocks||previous?.data?.rows||[];
  const oldMap=new Map(oldRows.map((p:any)=>[(p.symbol||p.id||previous?.data?.id)+':'+(p.tradeDate||p.date),p]));
  const datedRows=new Map(rows.map((r:any)=>[r.date||r.tradeDate,r]));
  for(const r of rows){
    // Institutional-only rows carry no price dataset and are never treated as price-ready.
    if(market&&r.close===null)continue;
    const normalized=priceIntegrity({...r,symbol:r.symbol||r.id||data.id,market:r.market||data.market,source:r.source||data.source},{symbol:stock?key.slice(6):undefined,tradeDate:key.startsWith('market-heatmap:')?dataDate||undefined:undefined});
    if(market&&dataDate&&normalized.tradeDate>dataDate)throw Error('PRICE_DATE_MISMATCH');
    const prior:any=stock&&r.previousTradeDate?datedRows.get(r.previousTradeDate):null;
    if(prior&&Math.abs(prior.close-r.previousClose)>1e-6)throw Error('PRICE_PREVIOUS_CLOSE_MISMATCH');
    const identity=normalized.symbol+':'+normalized.tradeDate;if(ids.has(identity))throw Error('PRICE_DUPLICATE_RECORD');ids.add(identity);
    for(const k of ['change','changePercent'])if(r[k]!==undefined&&r[k]!==null&&(normalized[k]===null||Math.abs(Number(r[k])-normalized[k])>1e-6))throw Error('PRICE_CHANGE_NOT_VALIDATED');
    if(r.changePct!==undefined&&r.changePct!==null&&(normalized.changePercent===null||Math.abs(r.changePct-normalized.changePercent)>1e-6))throw Error('PRICE_PERCENT_NOT_VALIDATED');
    const old:any=oldMap.get(identity);
    if(old&&sourcePriority(old.source||previous.data.source)>sourcePriority(r.source||data.source))throw Error('OFFICIAL_PRICE_DOWNGRADE_REJECTED');
  }
  if(stock&&dataDate!==rows.at(-1)?.date)throw Error('PRICE_SNAPSHOT_DATE_MISMATCH');
}
