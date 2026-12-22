function histogram(values) {
 const counts = {};
 for(const n of values)if(Number.isSafeInteger(n))counts[n]=(counts[n]??0)+1;
 return counts;
}

/** Read production's published universe and the same R2 batches as Smart Stock Screener. */
export async function auditMaCross(read) {
 async function get(path){
  const result=await read(path);
  if(result.status!==200)throw Error('MA_CROSS_HTTP_'+result.status+':'+path);
  return JSON.parse(result.text);
 }
 const [root,daily,first]=await Promise.all([
  get('/api/today-dashboard?roots=1'),
  get('/api/today-dashboard?screen=daily'),
  get('/api/today-dashboard?screen=ma-cross'),
 ]);
 const {snapshot}=root;
 const date=snapshot?.quoteDate||snapshot?.date;
 if(!date||!Array.isArray(snapshot?.quotes)||first.kind!=='ma-cross'||first.asOf!==date)
  throw Error('MA_CROSS_SNAPSHOT_DATE_MISMATCH');
 const pages=[first];
 let cursor=first.nextCursor;
 while(cursor!==null){
  if(pages.length>=30)throw Error('MA_CROSS_CURSOR_LIMIT');
  const url='/api/today-dashboard?'+new URLSearchParams({screen:'ma-cross',cursor,generation:first.generationId});
  const page=await get(url);
  if(page.cursor!==cursor||page.generationId!==first.generationId||page.asOf!==date||page.kind!=='ma-cross'||
     page.nextCursor!==null&&(!Number.isInteger(page.nextCursor)||page.nextCursor<=cursor))
   throw Error('MA_CROSS_GENERATION_CHANGED');
  pages.push(page);
  cursor=page.nextCursor;
 }
 const legacy=new Map(daily.records.map(row=>[row.market+':'+row.symbol,row]));
 const records=new Map(pages.flatMap(p=>p.records).map(row=>[row.market+':'+row.symbol,row]));
 const quotes=snapshot.quotes.filter(row=>/^[1-9][0-9]{3}$/.test(row.symbol)&&row.date===date&&row.close>0);
 const priorByMarket={};
 for(const market of ['TWSE','TPEx']){
  const calendar=snapshot.calendarByMarket?.[market]??snapshot.calendar??[];
  priorByMarket[market]=calendar.includes(date)?calendar.filter(value=>value<date).at(-1):undefined;
 }
 const before={ma20:{covered:0,matches:0},ma60:{covered:0,matches:0}};
 const after={ma20:{covered:0,matches:0},ma60:{covered:0,matches:0}};
 function result(metric,q,bars,key){
  const cross=metric?.maCross,prior=q.previousTradeDate??priorByMarket[q.market];
  if(metric?.date!==q.date||cross?.date!==q.date||cross.close!==q.close||
    !(cross.previousDate<q.date)||prior&&cross.previousDate!==prior||cross.samples<bars||typeof cross[key]!=='boolean')return undefined;
  return cross[key];
 }
 for(const q of quotes){
  const key=q.market+':'+q.symbol;
  const old=legacy.get(key),fallback=records.get(key);
  for(const [resultKey,bars,flag] of [['ma20',21,'three'],['ma60',61,'four']]){
   const oldValue=result(old,q,bars,flag);
   const fromShard=result(fallback,q,bars,flag);
   const newValue=fromShard??oldValue;
   for(const [counts,value] of [[before,oldValue],[after,newValue]]){
    if(value!==undefined)counts[resultKey].covered++;
    if(value===true)counts[resultKey].matches++;
   }
  }
 }
 return {date,quoteCount:quotes.length,masterCount:snapshot.masterCount,quoteGeneration:snapshot.generationId,
  technicalSource:'market_latest.json.dailyTechnicals',technicalGeneration:daily.generationId,
  technicalRecords:legacy.size,matchingTechnicalDate:quotes.filter(q=>legacy.get(q.market+':'+q.symbol)?.date===q.date).length,
  legacyBars:histogram([...legacy.values()].map(row=>row.availablePriceDays)),
  priorFieldCounts:Object.fromEntries(['prevClose','prevMa5','prevMa10','prevMa20','prevMa60','maCross'].map(key=>
   [key,[...legacy.values()].filter(row=>row[key]!=null).length])),
  dailyGeneration:first.generationId,shards:first.totalShards,sourceSamples:pages.flatMap(p=>p.sources).filter(path=>/\/(TWSE\/23|TPEx\/33)\.json$/.test(path)),
  failedShards:pages.flatMap(p=>p.failed),storedBars:histogram([...records.values()].map(row=>row.storedBars)),
  validBars:histogram([...records.values()].map(row=>row.validBars)),before,after};
}
