import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {setTimeout as delay} from 'node:timers/promises';
let bundleSequence=0;
export async function bundle(path,extra={}) {
 const r=await build({entryPoints:[path],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'test-runtime',setup(b){
 b.onResolve({filter:/market-source-proxy$/},(args)=>args.importer.includes('stock-lens-product-baseline')?null:({path:process.cwd()+'/lib/market-source-proxy.ts',namespace:'proxy'}));
 b.onLoad({filter:/.*/,namespace:'proxy'},async()=>({contents:await readFile(process.cwd()+'/lib/market-source-proxy.ts','utf8').then(s=>s+'\nbindMarketSourceEnvironment(globalThis.productEnv||{});') ,loader:'ts'}));
 b.onResolve({filter:/market-refresh-lock$/},()=>({path:'lock',namespace:'lock'}));
 b.onLoad({filter:/.*/,namespace:'lock'},()=>({contents:`export async function acquireMarketRefreshLock(now,key){if(key){if(globalThis.productJobLease)return null;globalThis.productJobLease=true;return {async renew(){return true},async release(){globalThis.productJobLease=false}}}if(globalThis.productLease)return null;const owner={};globalThis.productLease=owner;return {async renew(){return globalThis.productLease===owner},async release(){if(globalThis.productLease===owner)globalThis.productLease=null}}}`}));
 b.onResolve({filter:/server-snapshot$/},()=>({path:'db',namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`export async function readSnapshot(k){return globalThis.productDB.get(k)||null} export async function writeSnapshot(k,data,dataDate){globalThis.productWrites++;globalThis.productDB.set(k,{data,dataDate,updatedAt:Date.now()})} export async function snapshotKeys(p){return [...globalThis.productDB.keys()].filter(k=>k.startsWith(p))}`}));
 b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'env'}));
 b.onLoad({filter:/.*/,namespace:'env'},()=>({contents:'export const env=globalThis.productEnv||{};'}));
 }}],...extra});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text+'\n// isolated fixture '+(++bundleSequence)).toString('base64'));
}
export const twIds=['2330',...Array.from({length:104},(_,i)=>String(2400+i))];
export const tpIds=['6488',...Array.from({length:104},(_,i)=>String(6500+i))];
export const iso=d=>`${d.slice(0,4)}-${d.slice(4,6)}-${d.slice(6,8)}`;
export function prices(d,ids=twIds,tpex=false){
 const rows=ids.map(id=>[id,id==='2330'?'台積電':id==='6488'?'環球晶':`公司${id}`,String(100+Number(d.slice(-2))),'1','1000000','100000000','100','110','90']);
 return tpex?{stat:'ok',date:d,tables:[{fields:['代號','名稱','收盤','漲跌','成交股數','成交金額','開盤','最高','最低'],totalCount:rows.length,data:rows}]}:
 {stat:'OK',date:d,tables:[{fields:['證券代號','證券名稱','收盤價','漲跌價差','成交股數','成交金額','開盤價','最高價','最低價'],data:rows}]};
}
export function institutional(d,ids=twIds,tpex=false){
 const n=100+Number(d.slice(-2));
 if(tpex)return {stat:'ok',date:d,tables:[{fields:['代號','名稱',...Array.from({length:21},()=> '買進股數'),'三大法人買賣超股數合計'],totalCount:ids.length,data:ids.map(id=>[id,id==='6488'?'環球晶':`公司${id}`,n+10,10,n,0,0,0,n+10,10,n,2*n+10,10,2*n,3*n+10,10,3*n,0,0,0,3*n+10,10,3*n,6*n].map(String))}]};
 return {stat:'OK',date:d,fields:['證券代號','證券名稱','外陸資買賣超股數(不含外資自營商)','投信買賣超股數','自營商買賣超股數','三大法人買賣超股數'],data:ids.map(id=>[id,id==='2330'?'台積電':`公司${id}`,n,2*n,3*n,6*n].map(String))};
}
export function setup(t,{tpex=true,mismatch=false,latency=0,hole=null,closed=null,now='2026-10-02T12:00:00Z'}={}){
 t.mock.timers.enable({apis:['Date'],now:Date.parse(now)});
 t.mock.method(console,'error',()=>{});globalThis.productDB=new Map();globalThis.productWrites=0;globalThis.productLease=null;globalThis.productJobLease=false;globalThis.productEnv={};
 const prev=process.env.MARKET_SOURCE_PROXY_ANON_KEY;delete process.env.MARKET_SOURCE_PROXY_ANON_KEY;
 t.after(()=>{if(prev===undefined)delete process.env.MARKET_SOURCE_PROXY_ANON_KEY;else process.env.MARKET_SOURCE_PROXY_ANON_KEY=prev});
 const calls=[];let active=0,maxActive=0;
 t.mock.method(globalThis,'fetch',async(input,options)=>{
  const u=new URL(input),d=(u.searchParams.get('date')||'20261002').replaceAll('/','').replaceAll('-','');
  calls.push({u,options});active++;maxActive=Math.max(active,maxActive);
  try{
   if(latency)await delay(latency);
   const tp=u.hostname.includes('tpex'),relay=u.hostname==='official-relay.example';
   if(tp&&!tpex)return new Response('blocked',{status:403});
   if(hole===d)return new Response('unavailable',{status:500});
   if(closed===d)return Response.json(tp?{stat:'ok',date:d,tables:[{fields:['代號'],data:[],totalCount:0}]}:{stat:'很抱歉，沒有符合條件的資料!'});
   const date=tp&&mismatch?'20260930':d,kind=u.searchParams.get('kind');
   if(u.pathname.endsWith('MI_INDEX'))return Response.json(prices(date));
   if(u.pathname.endsWith('T86'))return Response.json(institutional(date));
   if(u.pathname.endsWith('dailyQuotes')||(relay&&kind==='tpex-prices'))return Response.json(prices(date,tpIds,true));
   if(u.pathname.endsWith('dailyTrade')||(relay&&kind==='tpex-institutional'))return Response.json(institutional(date,tpIds,true));
   return Response.json([]);
  }finally{active--}
 });return {calls,maxActive:()=>maxActive};
}
export const request=(path)=>new Request('http://local'+path);
export async function history(GET,target=30){let j;for(let i=0;i<12;i++){const r=await GET(request('/api/market-flow?mode=history'));if(!r.ok)throw Error(await r.text());j=await r.json();if((j.storedHistoryDays||j.historyDays)>=target)return j}throw Error('history incomplete '+j?.historyDays)}
