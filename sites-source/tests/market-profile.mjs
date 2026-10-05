// Controlled upstream latency measures API behavior, not production Internet speed.
import {bundle,setup,request} from './market-product-fixtures.mjs';
import {mock} from 'node:test';
const baseline=process.argv[2];
const metrics=[];
for(const [label,path] of [['before',baseline+'/app/api/market-flow/route.ts'],['after','app/api/market-flow/route.ts']]){
 const hooks=[];const t={mock,after(fn){hooks.push(fn)}};
 const tracker=setup(t,{latency:25});const {GET}=await bundle(path);
 let at=performance.now();await GET(request('/api/market-flow?refresh=1'));const summary=performance.now()-at;
 const start=tracker.calls.length;at=performance.now();const r=await GET(request('/api/market-flow?mode=history'));const history=performance.now()-at;
 const data=await r.json();const coldCalls=tracker.calls.length-start;
 const before=tracker.calls.length;at=performance.now();await GET(request('/api/market-flow?cached=1'));const cached=performance.now()-at;
 metrics.push({label,summaryMs:+summary.toFixed(2),historyBatchMs:+history.toFixed(2),historyDays:data.historyDays,historyRequests:coldCalls,cachedReadMs:+cached.toFixed(2),cachedReadRequests:tracker.calls.length-before,maxConcurrent:tracker.maxActive()});
 hooks.forEach(fn=>fn());mock.reset();
}
console.log(JSON.stringify({controlledUpstreamLatencyMs:25,metrics},null,2));
