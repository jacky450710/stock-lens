import { ANOMALY_VERSION } from './institutional-anomaly';
import { readSnapshot, writeSnapshot } from './server-snapshot';
import { taipeiTradingCandidates } from './latest-trading-day';

// One official session ledger supplies stock reads, rolling periods and ranking.
// Publish bucket generations before their pointer, so readers never see half an index.
export async function writeInstitutionalIndex(sessions: any[], ledger: Map<string, any>) {
  const latest = sessions.map(s => s.date).sort().at(-1);
  if (!latest) return {};
  const calendars:Record<string,string[]>={};
  for (const [market, field, rowsField] of [['TWSE','twse','twInstitutional'],['TPEx','tpex','tpexInstitutional']] as const) {
    const old = (await readSnapshot<any>(`institutional-history:calendar:${market}`))?.data;
    if(old?.source==='verified official market-session ledger') {
      const missing=(old.dates||[]).filter((date:string)=>!ledger.has(date));
      const saved=await Promise.all(missing.map(async(date:string)=>(await readSnapshot<any>('market-session:official-v1:'+date))||(await readSnapshot<any>('market-session-closure:v1:'+date))));
      missing.forEach((date:string,i:number)=>{if(saved[i]?.data)ledger.set(date,saved[i]!.data)});
    }
    const dates: string[] = [];
    for (const date of taipeiTradingCandidates(90).filter(d => d <= latest)) {
      const day = ledger.get(date);
      if (day?.coverage?.[field]) dates.push(date);
      else if (!day?.closures?.[field] && !(old?.source==='verified official market-session ledger' && date<old.latestDate && date>=old.dates?.[0] && !old.dates.includes(date))) break; // An upstream error is never a holiday.
      if (dates.length === 30) break;
    }
    if (!dates.length) continue;
    dates.sort();
    const revision = JSON.stringify(dates.map(d => [d, ledger.get(d)?.checkedAt]));
    calendars[market]=dates;
    if (old?.revision === revision) continue;
    const generation = crypto.randomUUID();
    const buckets: Array<Record<string, any>> = Array.from({length:20}, () => ({}));
    for (const date of dates) {
      const day = ledger.get(date);
      const quotes = new Map([...day.twDaily.rows, ...day.tpexDaily].map((p:any) => [p.symbol,p]));
      for (const r of day[rowsField]) {
        if (!/^[1-9]\d{3}$/.test(r.id) || r.date !== date) continue;
        const p:any = quotes.get(r.id), bucket=buckets[Number(r.id)%20];
        const stock=bucket[r.id] ||= {days:[],name:r.name,source:r.source};
        // Include foreign dealers consistently with the official aggregate and ranking.
        stock.days.push({date,foreign:r.total-r.trust-r.dealer,trust:r.trust,dealer:r.dealer,total:r.total,
          volume:p?.volume??null,turnoverValue:p?.turnoverValue??null,source:r.source});
      }
    }
    for(let i=0;i<20;i+=4) await Promise.all(buckets.slice(i,i+4).map((data,j) =>
      writeSnapshot(`institutional-history:${market}:index:${generation}:${i+j}`,data,latest)));
    await writeSnapshot(`institutional-history:calendar:${market}`,{market,status:'READY',generation,latestDate:dates.at(-1),
      dates,readyDates:dates.length,revision,source:'verified official market-session ledger',scoringVersion:ANOMALY_VERSION},dates.at(-1)!);
  }
  return calendars;
}
