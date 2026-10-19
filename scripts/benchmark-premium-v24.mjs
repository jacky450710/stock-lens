import {execFileSync} from 'node:child_process';import {writeFileSync} from 'node:fs';import {build} from 'esbuild';import {performance} from 'node:perf_hooks';
import {runtime} from '../tests/v2-runtime.mjs';
const db=runtime(),raw=globalThis.__v2env.DB;let calls=0;
globalThis.__v2env.DB={prepare(sql){const p=raw.prepare(sql);return {bind(...args){p.bind(...args);return this},async first(){calls++;await new Promise(r=>setTimeout(r,20));return p.first()},async all(){calls++;await new Promise(r=>setTimeout(r,20));return p.all()},run:()=>p.run(),syncRun:()=>p.syncRun()}},batch:raw.batch};
const load=async source=>{const b=await build({stdin:{contents:source,resolveDir:process.cwd()+'/lib',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'runtime',setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const env=globalThis.__v2env'}));}}]});return import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64')+'#'+crypto.randomUUID())};
const old=execFileSync('git',['show',(process.argv[2]||'HEAD^')+':lib/server-snapshot.ts'],{encoding:'utf8'}),fresh=await import('node:fs').then(f=>f.readFileSync('lib/server-snapshot.ts','utf8'));
const before=await load(old),after=await load(fresh);
await after.writeSnapshot('benchmark:trusted-quote',{id:'1303',close:100,source:'disclosed synthetic benchmark fixture'},null);
const metrics=[];
for(const [stage,api]of [['before',before],['after',after]]){calls=0;const times=[];for(let i=0;i<30;i++){const t=performance.now();await api.readSnapshot('benchmark:trusted-quote');times.push(performance.now()-t)}const values=times.slice().sort((a,b)=>a-b);metrics.push({stage,samples:times.length,p50Ms:+values[Math.floor(values.length*.5)].toFixed(2),p95Ms:+values[Math.floor(values.length*.95)].toFixed(2),coldMs:+times[0].toFixed(2),d1RequestCount:calls});}
const result={conditions:'Local Node + SQLite, 20ms emulated D1 roundtrip per query, 30 sequential identical trusted snapshot reads. Not browser/iPhone or production latency.',metrics};
writeFileSync('/workspace/work/premium-v24/performance.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
