// Local runtime metrics. These are NOT Cloudflare CPU, billing or memory limits.
import {runtime,loadRuntime} from '../tests/v2-runtime.mjs';
const sqlite=runtime(),b=await loadRuntime('lib/premium-batch-writer.ts');
const date='2026-10-08';
const rows=Array.from({length:1244},(_,i)=>({symbol:String(1000+i),market:'上市',tradeDate:date,date,open:100,high:105,low:98,close:103,previousClose:100,previousTradeDate:'2026-10-07',change:3,changePercent:3,changePct:3,volume:1000,turnoverValue:103000,source:'TWSE'}));
const percentile=(a,p)=>a.toSorted((x,y)=>x-y)[Math.ceil(a.length*p)-1];
const results=[];
for(const size of [25,50]){const times=[],cpus=[],heap=[],rss=[],sql=[];let job=await b.beginRowWrite('official-price-day:TWSE:'+date,{market:'上市',tradeDate:date,source:'TWSE',rows},date,'benchmark-'+size,size),failures=0;
 while(job.stage!=='complete'){const cpu=process.cpuUsage(),start=performance.now();try{job=await b.stepRowWrite(job)}catch(e){failures++;throw e;}times.push(performance.now()-start);const used=process.cpuUsage(cpu);cpus.push((used.user+used.system)/1000);heap.push(process.memoryUsage().heapUsed);rss.push(process.memoryUsage().rss);if(job.metrics?.sqlStatements)sql.push(job.metrics.sqlStatements);}
 const dbRows=sqlite.prepare('SELECT COUNT(*) n FROM data_snapshot_chunks WHERE key=?').get(job.generation).n;
 results.push({batchSize:size,rows:rows.length,invocations:times.length,localWallP50Ms:percentile(times,.5),localWallP95Ms:percentile(times,.95),localWallMaxMs:Math.max(...times),localCpuP95Ms:percentile(cpus,.95),localHeapMaxMB:Math.max(...heap)/1048576,localRssMaxMB:Math.max(...rss)/1048576,maxRowWriteSQL:Math.max(...sql),candidateBytes:job.metrics.inputBytes,requestMaxRows:size,readbackChunks:dbRows,successRate:1,errorRate:failures/times.length});
}
console.log(JSON.stringify({environment:'Node SQLite; not production Worker resource measurement',results,selectedBatchSize:25,batch100:'not run: production resource headroom is unverified'},null,2));
