import {readFileSync,writeFileSync} from 'node:fs';
import {loadTS} from './load-ts.mjs';
const {anomalySnapshotFromStock}=await loadTS('lib/institutional-canonical.ts');
const {toChipRows}=await loadTS('lib/institutional.ts');
const {selectAnomalyRanking:select}=await loadTS('lib/anomaly-ranking.ts');
const sources=JSON.parse(readFileSync('/tmp/gate-candidates.json'));
const snapshots=sources.map(r=>{
 const chips=JSON.parse(readFileSync(`/tmp/gate-history/${r.id}-TaiwanStockInstitutionalInvestorsBuySell.json`)).data.filter(c=>c.date<r.date);
 const bars=JSON.parse(readFileSync(`/tmp/gate-history/${r.id}-TaiwanStockPrice.json`)).data.filter(p=>p.date<=r.date).map(p=>({date:p.date,open:p.open,high:p.max,low:p.min,close:p.close,volume:p.Trading_Volume,turnoverValue:p.Trading_money}));
 return anomalySnapshotFromStock({id:r.id,name:r.name,market:r.market,bars,chips:[...chips,...toChipRows([r],r.id)],priceDataDate:bars.at(-1)?.date,chipDiagnostics:{source:`${r.source} latest + FinMind historical shares/TWD`},fetchedAt:new Date().toISOString()});
});
const date=snapshots.map(s=>s.tradeDate).sort().at(-1), current=snapshots.filter(s=>s.tradeDate===date),summary={tradeDate:date,records:current.flatMap(s=>s.records)};
const lists={};for(const kind of ['total','trust'])for(const side of ['buy','sell'])lists[kind+'_'+side]=select(summary,kind,side);
const intersection=['total','trust'].reduce((n,k)=>n+lists[k+'_buy'].filter(b=>lists[k+'_sell'].some(s=>s.symbol===b.symbol&&s.tradeDate===b.tradeDate)).length,0);
const result={checkedAt:new Date().toISOString(),scope:'official latest TWSE/TPEx + FinMind historical source responses; local canonical engine (not yet published)',institutionalDataDate:date,priceDataDate:current.map(s=>s.priceDataDate).sort().at(-1),historyCounts:{twse:snapshots.filter(s=>s.market==='上市').reduce((n,s)=>n+s.canonicalDays.length,0),tpex:snapshots.filter(s=>s.market==='上櫃').reduce((n,s)=>n+s.canonicalDays.length,0)},records:summary.records.length,counts:Object.fromEntries(Object.entries(lists).map(([k,v])=>[k,v.length])),intersection,examples:Object.fromEntries(Object.entries(lists).map(([k,v])=>[k,v.slice(0,3)])),targeted:current.filter(s=>['4104','2308','2330','2344','6488'].includes(s.symbol)).map(s=>({symbol:s.symbol,date:s.tradeDate,history:s.canonicalDays.length,records:s.records})),snapshots};
result.gateA=result.historyCounts.twse>0&&result.historyCounts.tpex>0&&Object.values(result.counts).every(n=>n>0)&&intersection===0?'PASS':'FAIL';
writeFileSync('reports/phase6-gate-audit.json',JSON.stringify(result,null,2));console.log(JSON.stringify({...result,snapshots:undefined,examples:undefined,targeted:undefined},null,2));
