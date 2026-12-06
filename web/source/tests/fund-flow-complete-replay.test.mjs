import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {loadTS} from './load-ts.mjs';
const {FUND_SECTORS}=await loadTS('lib/fund-sector-registry.ts');
const model=await loadTS('lib/fund-sector-model.ts');
const {nasFundFlow}=await loadTS('lib/nas-fund-flow.ts');
const {buildNasAnalytics}=await loadTS('lib/nas-analytics.ts');
const {validDiskAnalytics,NAS_DISK_REVISION}=await loadTS('lib/nas-analytics-disk.ts');
const {rotationMotionFrame}=await loadTS('components/stock/use-rotation-motion.ts');
const {playbackLayout,rotationDomains,rotationCohort}=await loadTS('lib/rotation-playback-layout.ts');
function fixture(){
 const ids=[...new Set(FUND_SECTORS.flatMap(s=>s.ids))],calendar=Array.from({length:40},(_,i)=>new Date(Date.UTC(2026,8,i+1)).toISOString().slice(0,10)),date=calendar.at(-1);
 const quotes=ids.map((symbol,i)=>({symbol,market:i%2?'TPEx':'TWSE',name:symbol,date,close:100+i,pct:i%9-4,shares:100000,turnover:10000000}));
 const generationId='flow-regression-v112';
 const stocks=quotes.map((q,i)=>({symbol:q.symbol,market:q.market,sourceGeneration:generationId,days:calendar.map((date,j)=>({date,foreign:(i+1)*(j%7-3),trust:i%2?-11:11,dealer:0,total:(i+1)*(j%7-3)+(i%2?-11:11)}))}));
 return {snapshot:{generationId,quotes,quoteCount:quotes.length,calendar,date,generatedAt:date+'T12:00:00Z',shardCount:121,masterCount:quotes.length,sectors:[]},stocks};
}
test('66 explicit baskets have 5–15 unique constituents; required ASIC and IC names are included',()=>{
 assert.equal(FUND_SECTORS.length,66);
 for(const s of FUND_SECTORS){assert(s.ids.length>=5&&s.ids.length<=15,s.name);assert.equal(new Set(s.ids).size,s.ids.length);}
 for(const id of ['3661','3443','3035','3529','6643','6533','4968'])assert(FUND_SECTORS.find(s=>s.name==='客製化 ASIC／矽智財').ids.includes(id));
 for(const id of ['2454','3034','2379','5274','8299','2458'])assert(FUND_SECTORS.find(s=>s.name==='無晶圓廠系統單晶片設計').ids.includes(id));
});
test('all constituent prices, changes and exact five-day signed amounts resolve from the shared complete root',()=>{
 const {snapshot,stocks}=fixture(),flow=nasFundFlow(snapshot,stocks);
 for(const s of FUND_SECTORS){const d=model.sectorFlowDetail(s.name,flow.days,flow.date,5);assert(d.complete,s.name);for(const m of d.members){const q=snapshot.quotes.find(q=>q.symbol===m.id),stock=stocks.find(s=>s.symbol===m.id);assert.equal(m.price,q.close);assert.equal(m.changePct,q.pct);assert.equal(m.availableDays,5);assert.equal(m.amount,stock.days.slice(-5).reduce((n,d)=>n+d.total,0)*q.close/1e8);}
 for(const [mode,key,direction] of [['amount','amount',-1],['sell','amount',1],['change','changePct',-1]]){const rows=model.sortSectorMembers(d.members,mode);for(let i=1;i<rows.length;i++)assert(direction*(rows[i][key]-rows[i-1][key])>=0);}}
});
test('121 shards hydrate progressively; concurrent tabs share requests and only complete generations replace disk cache',async()=>{
 const {snapshot,stocks}=fixture(),client=await loadTS('lib/nas-analytics-client.ts'),original=globalThis.fetch;snapshot.quoteReferenceVersion='legacy-reference';snapshot.quotes=snapshot.quotes.map(q=>({...q,previousClose:null,change:null}));
 const pageCount=Math.ceil(121/1),chunks=Array.from({length:pageCount},(_,i)=>stocks.slice(Math.floor(i*stocks.length/pageCount),Math.floor((i+1)*stocks.length/pageCount))),parts=chunks.map(c=>buildNasAnalytics(snapshot,c));
 let calls=0,release,reached;const waiting=new Promise(r=>release=r),atLast=new Promise(r=>reached=r);
 globalThis.fetch=async input=>{calls++;const u=new URL(input,'https://example.com');if(u.searchParams.has('meta'))return Response.json({generationId:snapshot.generationId});if(u.searchParams.has('roots'))return Response.json({snapshot,generationId:snapshot.generationId,totalShards:121,batchSize:1});const cursor=Number(u.searchParams.get('cursor')||0),page=cursor/1;if(page===pageCount-1){reached();await waiting;}return Response.json({snapshot:page===0?snapshot:undefined,generationId:snapshot.generationId,stocks:chunks[page],analytics:parts[page],cursor,nextCursor:page===pageCount-1?null:cursor+1,loadedShards:Math.min(121,cursor+1),totalShards:121,diagnostics:page===pageCount-1?[{path:'institutional/TPEx/99.json',records:0,contentSha256:'a'.repeat(64),errorCode:'NAS_ANALYSIS_NO_VALID_DAYS'}]:undefined,errors:page===pageCount-1?[{path:'institutional/TPEx/99.json#9900',errorCode:'NAS_ANALYSIS_NO_VALID_DAYS'},{errorCode:'LEGACY_ROW_WARNING'}]:[]});};
 try{const first=client.refreshNasAnalytics(true),second=client.refreshNasAnalytics(true);assert.equal(first,second);await atLast;assert(client.getNasAnalyticsState().snapshot);assert(client.getNasAnalyticsState().stocks.length>0);assert(client.getNasAnalyticsState().loaded<121);release();await first;const completed=client.getNasAnalyticsState();assert.equal(calls,pageCount+2);assert.equal(completed.loaded,121);assert.equal(completed.error,'');assert.equal(completed.warnings,2);assert.equal(completed.snapshot.sectors.length,66);assert.equal(completed.stocks.length,stocks.length);
 const disk={...completed,revision:NAS_DISK_REVISION,generationId:snapshot.generationId,savedAt:Date.now()};assert(validDiskAnalytics(disk));assert(!validDiskAnalytics({...disk,loaded:120}));assert(!validDiskAnalytics({...disk,snapshot:{...disk.snapshot,quotes:[]}}));
 globalThis.fetch=async()=>Response.json({errorCode:'R2_READ_FAILED'},{status:503});await client.refreshNasAnalytics(true);assert.equal(client.getNasAnalyticsState().snapshot,completed.snapshot);assert.equal(client.getNasAnalyticsState().error,'R2_READ_FAILED');
 }finally{globalThis.fetch=original;}
});
test('continuous projection crosses both axes; sixty subframes lerp exactly with stable identities and endpoints',()=>{
 const node=(name,x,y)=>({name,netAmount:x,acceleration:y,quadrant:'加速流入',complete:true}),frames=[{date:'a',nodes:[node('A',-100,-100),node('B',20,40)]},{date:'b',nodes:[node('A',100,100),node('B',-20,-40)]}],names=rotationCohort(frames),domain=rotationDomains(frames,names),a=playbackLayout(frames[0].nodes,375,domain).nodes,b=playbackLayout(frames[1].nodes,375,domain).nodes;
 const solo=playbackLayout([frames[0].nodes[0]],375,domain).nodes[0];assert.equal(a[0].px,solo.px);assert.equal(a[0].py,solo.py);
 let previous=a[0].px;for(let i=0;i<=60;i++){const p=rotationMotionFrame(a,b,i/60);assert.equal(p[0].id,a[0].id);assert(p[0].px>=previous);assert(Math.abs(p[0].px-(a[0].px+(b[0].px-a[0].px)*i/60))<1e-9);previous=p[0].px;}
 assert.equal(rotationMotionFrame(a,b,.5)[0].px,187.5);assert.equal(rotationMotionFrame(a,b,.5)[0].py,215);assert.deepEqual(rotationMotionFrame(a,b,1),b);
});
if(process.env.STOCK_LENS_LIVE_BATCH_DIR)test('retained real 121-shard download: every configured member has a quote, daily change and five actual flow dates',()=>{
 const batches=readdirSync(process.env.STOCK_LENS_LIVE_BATCH_DIR).map(f=>JSON.parse(readFileSync(process.env.STOCK_LENS_LIVE_BATCH_DIR+'/'+f))),snapshot=batches.find(b=>b.snapshot).snapshot,stocks=batches.flatMap(b=>b.stocks),flow=nasFundFlow(snapshot,stocks);assert.equal(batches.length,16);assert.equal(Math.max(...batches.map(b=>b.loadedShards)),121);
 let count=0;for(const s of FUND_SECTORS){const d=model.sectorFlowDetail(s.name,flow.days,flow.date,5);for(const m of d.members){assert(m.complete,`${s.name} ${m.id}: ${m.availableDays}/5`);assert.notEqual(m.price,null);assert.notEqual(m.changePct,null);count++;}}
 console.log(JSON.stringify({generationId:snapshot.generationId,quotes:snapshot.quotes.length,stocks:stocks.length,sectors:66,verifiedMemberships:count,missing:0}));
});

test('motion preserves known finite geometry for missing/invalid observations and never emits invalid SVG points',()=>{
 const a={id:'a',px:10,py:20,diameter:40},b={id:'b',px:30,py:40,diameter:50};
 for(const progress of [0,.5,1,NaN,Infinity]){
  const result=rotationMotionFrame([a,b],[{...a,px:NaN},{id:'bad',px:Infinity,py:NaN,diameter:-1}],progress,true,true);
  assert.deepEqual(result,[a,b]);for(const point of result)for(const key of ['px','py','diameter'])assert(Number.isFinite(point[key]));
 }
 assert.deepEqual(rotationMotionFrame([],[],1),[]);assert.deepEqual(rotationMotionFrame([], [a], .5),[a]);
 const invalid=playbackLayout([{name:'bad',netAmount:NaN,acceleration:Infinity}],NaN,{amount:NaN,acceleration:Infinity});assert.equal(invalid.nodes.length,0);assert(Number.isFinite(invalid.width));
});

const {placeQuadrantBubbles,bubbleSpacingPass,separateAnimatedBubbles}=await loadTS('lib/fund-bubble-layout.ts');
test('star map every settled pair has8px clearance; quadrant and border constraints hold across narrow sizes and adversarial clusters',()=>{
 const quadrants=['加速流入','流入放緩','流出放緩','加速流出'];
 for(const width of [220,240,280,320,350,390,768,1024])for(const pattern of ['identical','near-zero','extreme','mixed']){
  const input=quadrants.flatMap((quadrant,q)=>Array.from({length:9},(_,i)=>({name:q+'-'+i,quadrant,netAmount:(q<2?1:-1)*(pattern==='near-zero'?.00001:pattern==='extreme'&&i===0?1136:pattern==='identical'?250:30+i*31),acceleration:(q===0||q===2?1:-1)*(pattern==='identical'?1:20+i),x:50,y:q===0||q===2?40:60,size:60})));
  const layout=placeQuadrantBubbles(input,true,width);assert.equal(layout.nodes.length,16);assert(layout.height>=380&&layout.height<=420);assert(layout.nodes.every(n=>n.diameter<=68));assert(bubbleSpacingPass(layout.nodes,8),width+pattern);assert.deepEqual(layout,placeQuadrantBubbles(input,true,width));
  for(const n of layout.nodes){const r=n.diameter/2;assert(n.px-r>=0&&n.px+r<=width);assert(n.py-r>=0&&n.py+r<=layout.height);assert((n.quadrant==='流出放緩'||n.quadrant==='加速流出')?n.px+r<=width/2:n.px-r>=width/2);assert((n.quadrant==='加速流入'||n.quadrant==='流出放緩')?n.py+r<=layout.height/2:n.py-r>=layout.height/2);}
  const reversed=placeQuadrantBubbles(input.map(n=>{const quadrant=quadrants[(quadrants.indexOf(n.quadrant)+2)%4];return {...n,quadrant,netAmount:(quadrant==='加速流入'||quadrant==='流入放緩'?1:-1)*Math.abs(n.netAmount)*1.1,acceleration:n.acceleration*.5,y:quadrant==='加速流入'||quadrant==='流出放緩'?40:60}}),true,width);let previous=layout.nodes.map(n=>({...n,id:n.name}));const target=reversed.nodes.map(n=>({...n,id:n.name})),height=Math.max(layout.height,reversed.height);
  for(let frame=0;frame<=60;frame++){const raw=rotationMotionFrame(previous,target,frame/60);previous=separateAnimatedBubbles(raw,previous,target,width,height);assert(bubbleSpacingPass(previous,8),'animated collision '+width+pattern+frame);}
 }
});

const {shortStarTrail,starTrailColor}=await loadTS('lib/star-map-trails.ts');
test('compact canvas stays fixed even when a locked cohort crowds one quadrant; tails use at most3 real observations and never span the chart',()=>{
 const rows=Array.from({length:16},(_,i)=>({name:'n'+i,quadrant:'加速流入',netAmount:i+1,acceleration:10,x:50,y:40,size:60}));
 const layout=placeQuadrantBubbles(rows,true,302,0,undefined,rows.map(r=>r.name));assert.equal(layout.nodes.length,4);assert.equal(layout.height,380);assert(bubbleSpacingPass(layout.nodes,8));assert.equal(rows.length,16);
 const points=[{px:0,py:0},{px:10,py:0},{px:20,py:0},{px:30,py:0}];assert.deepEqual(shortStarTrail(points),points.slice(-3));assert.equal(shortStarTrail([...points,{px:300,py:300}]).length,1);assert.equal(shortStarTrail([{px:NaN,py:0}]).length,0);assert.notEqual(starTrailColor('加速流入'),starTrailColor('加速流出'));assert.equal(starTrailColor('','foreign'),'#3ba7ff');
});

test('cached generation upgrades quote-reference fields without rereading institutional shards or losing sector calculations',async()=>{const client=await loadTS('lib/nas-analytics-client.ts'),before=client.getNasAnalyticsState(),original=fetch,clock=Date.now,start=clock();assert.equal(before.loaded,121);let meta=0,roots=0;Date.now=()=>start+61001;globalThis.fetch=async input=>{const u=new URL(input,'https://fixture');if(u.searchParams.has('meta')){meta++;return Response.json({generationId:before.snapshot.generationId});}if(u.searchParams.has('roots')){roots++;return Response.json({generationId:before.snapshot.generationId,snapshot:{...before.snapshot,quoteReferenceVersion:'official-reference-v3',quotes:before.snapshot.quotes.map(q=>({...q,previousClose:99,change:1}))}});}throw Error('CACHED_SHARDS_MUST_NOT_REDOWNLOAD');};try{await client.refreshNasAnalytics();const after=client.getNasAnalyticsState();assert.equal(meta,1);assert.equal(roots,1);assert.equal(after.stocks,before.stocks);assert.equal(after.snapshot.sectors,before.snapshot.sectors);assert.equal(after.snapshot.quotes[0].previousClose,99);assert.equal(after.loaded,121);}finally{globalThis.fetch=original;Date.now=clock;}});
