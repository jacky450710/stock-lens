import assert from 'node:assert/strict';
import test from 'node:test';
import {loadTS} from './load-ts.mjs';
const {missingScoreNotice,scanMessage,suggestRelaxation,marketCount}=await loadTS('lib/screen-feedback.ts');
const {bubbleAmount,bubbleText,placeQuadrantBubbles,bubbleSpacingPass,separateAnimatedBubbles}=await loadTS('lib/fund-bubble-layout.ts');
const {tpexValuationRows,loadTpexValuations,tpexValuationUrl}=await loadTS('lib/tpex-valuation.ts');
const {createOfficialPublicReader}=await loadTS('lib/official-public-read.ts');
const {officialValuationMetrics}=await loadTS('lib/fundamental-normalization.ts');
const sample={Date:'1151113',SecuritiesCompanyCode:'1240',PriceEarningRatio:'11.74',YieldRatio:'0.93',PriceBookRatio:'1.65'};
test('TPEx official OpenAPI preserves ROC valuation date, ratios and unavailable PE',()=>{
 const [r]=tpexValuationRows([sample]);
 const values=officialValuationMetrics(r,tpexValuationUrl);
 assert.deepEqual([r.Code,r.Date,values.pe.value,values.pb.value,values.yield.value],['1240','2026-11-13',11.74,1.65,.93]);
 const [loss]=tpexValuationRows([{...sample,PriceEarningRatio:'--'}]);
 assert.equal(officialValuationMetrics(loss,tpexValuationUrl).pe.value,null);
 assert.throws(()=>tpexValuationRows([{...sample,Date:'99991231'}]));
});
test('TPEx error page redirect rejected, alternate report uses its actual date',async()=>{
 const urls=[];
 const read=createOfficialPublicReader(async url=>{
  urls.push(String(url));return new Response(null,{status:302,headers:{Location:'/errors/404.html'}});
 });
 await assert.rejects(read(tpexValuationUrl),/OFFICIAL_REDIRECT_ERROR_PAGE/);
 const data=await loadTpexValuations(read,async(url,init)=>{
  assert.equal(init.method,'POST');
  assert.equal(init.body.get('response'),'json');
  return Response.json({stat:'ok',date:'20261113',tables:[{fields:['代號','本益比','股價淨值比','殖利率(%)'],data:[['1240','11.74','1.65','0.93']]}]});
 });
 assert.deepEqual(urls,[tpexValuationUrl,tpexValuationUrl]);
 assert.equal(data.rows[0].Date,'2026-11-13');
 assert.equal(officialValuationMetrics(data.rows[0],data.source).pe.value,11.74);
 await assert.rejects(loadTpexValuations(read,async()=>new Response('<html>error</html>',{headers:{'Content-Type':'text/html'}})),/OFFICIAL_RESPONSE_HTML/);
 assert.throws(()=>tpexValuationRows({stat:'ok',tables:[{fields:['代號','本益比'],data:[['1240','1']]}]}));
});
test('opening and pending scans show no zero matches, including paused scans',()=>{
 for(const args of [[true,false,false,0,0],[false,true,true,2,10],[false,true,false,0,20]])
  assert.doesNotMatch(scanMessage(...args,0),/已符合|掃描完成/);
 assert.match(scanMessage(false,false,false,20,20,0),/已符合 0 檔/);
 assert.match(scanMessage(false,true,false,5,20,2),/已符合 2 檔/);
 assert.equal(marketCount(1956,1990),1956);
 assert.equal(marketCount(1956,1957),1956);
 assert.equal(marketCount(-1,30),30);
});
test('relaxation counts only a single proven exclusion and removes just that filter',()=>{
 let selected=['a','b'];
 const filters=selected.map(name=>({name,test:r=>r[name],remove:()=>{selected=selected.filter(n=>n!==name)}}));
 const rows=[{a:true,b:true},{a:true,b:false},{a:true,b:false},{a:false,b:true},{a:false,b:false},{a:false},{b:true}];
 const rescue=suggestRelaxation(rows,filters,1);
 assert.deepEqual([rescue.name,rescue.total,rescue.added],['b',3,2]);
 rescue.remove();assert.deepEqual(selected,['a']);
 assert.equal(suggestRelaxation(rows,filters,3),null);
 assert.equal(suggestRelaxation(rows,filters.slice(1),0),null);
});
test('extreme inflows stay within short-side limit',()=>{
 for(const width of [180,320,420,1024]){
  const layout=placeQuadrantBubbles([{name:'A',netAmount:1e18,y:1,quadrant:'加速流入'}],true,width,0,{amount:1,momentum:1});
  const [node]=layout.nodes;
  assert.ok(node.diameter/2<=.12*Math.min(width,layout.height));
  assert.ok(node.py-node.diameter/2>=36);
 }
});

test('daily assessment gaps are reported only after loading and scanning both finish',()=>{
 for(const [waiting,pending] of [[true,true],[true,false],[false,true]]){
  assert.equal(missingScoreNotice(waiting,pending,7),'');
 }
 assert.equal(missingScoreNotice(false,false,0),'');
 assert.equal(missingScoreNotice(false,false,7),'日 K 評析暫缺 7 檔');
});
test('sector names stay distinct, intact and at most two lines',async()=>{
 const {bubbleLabels}=await loadTS('lib/star-map-trails.ts');
 const {FUND_SECTORS}=await loadTS('lib/fund-sector-registry.ts');
 const names=FUND_SECTORS.map(s=>s.name);
 const labels=bubbleLabels(names);
 const flat=name=>labels.get(name).replace(/\s/g,'');
 assert.equal(new Set(names.map(flat)).size,names.length);
 assert.equal(flat('銀行／金控'),'銀行金控');
 assert.equal(flat('散熱風扇'),'散熱風扇');
 assert.notEqual(flat('晶圓代工'),flat('先進製程晶圓代工'));
 for(const label of labels.values()){
  assert.ok(label.split('\n').length<=2);
  assert.doesNotMatch(label,/[／/](\n|$)/);
 }
 const aliases=['金融｜銀行/金控','其他｜銀行／金控','銀行／金控'];
 assert.equal(new Set(bubbleLabels(aliases).values()).size,3);
 assert.deepEqual(bubbleLabels(aliases),bubbleLabels(aliases.reverse()));
});
test('absolute flow controls diameter beyond P90 without flattening the leaders',()=>{
 const rows=[1,100,500,-500].map((netAmount,i)=>({
  name:String(i),netAmount,quadrant:netAmount>0?'加速流入':'加速流出',y:1,
 }));
 for(const width of [280,360,768]){
  const {nodes}=placeQuadrantBubbles([...rows,rows[0]],true,width,0,{amount:50,momentum:100});
  assert.equal(nodes.length,4);
  const [small,medium,large,out]=nodes.map(n=>n.diameter);
  assert.ok(small<medium&&medium<large&&large<=84);
  assert.equal(large,out);
  assert.ok(bubbleSpacingPass(nodes));
 }
});
test('moving bubbles protect both axes and the top and bottom captions',()=>{
 const rows=['加速流入','流出放緩','加速流出','流入放緩'].flatMap(quadrant=>
  Array.from({length:4},(_,i)=>({name:quadrant+i,quadrant,netAmount:10**i,y:1})));
 for(const width of [180,280,320,390,820]){
  const {nodes,height}=placeQuadrantBubbles(rows,true,width);
  const crossing=nodes.map(n=>({...n,px:width-n.px,py:height-n.py}));
  for(const frame of [nodes,separateAnimatedBubbles(crossing,[],nodes,width,height)]){
   assert.ok(bubbleSpacingPass(frame));
   for(const {px,py,diameter,quadrant} of frame){
    const r=diameter/2;
    assert.ok(py-r>=44&&py+r<=height-44);
    assert.ok(quadrant.includes('流出')?px+r<=width/2:px-r>=width/2);
    assert.ok(['加速流入','流出放緩'].includes(quadrant)?py+r<=height/2:py-r>=height/2);
   }
  }
 }
});
test('each star keeps signed flow beneath the name and clear of the top right badge',async()=>{
 const {bubbleLabels}=await loadTS('lib/star-map-trails.ts');
 const {FUND_SECTORS}=await loadTS('lib/fund-sector-registry.ts');
 for(const label of bubbleLabels(FUND_SECTORS.map(s=>s.name)).values()){
  for(const [net,partial,expected] of [[168.7,false,'+168.7億'],[-21.5,false,'−21.5億'],[.001,true,'≈+10萬'],[0,false,'+0.0億']]){
   const rows=bubbleText(label,bubbleAmount(net,partial));
   assert.deepEqual(rows.map(r=>r.text),[...label.split('\n'),expected]);
   for(const {width,y,size} of rows){
    const top=y-size*.9,bottom=y+size*.25;
    assert.ok(Math.hypot(width/2,Math.max(50-top,bottom-50))<49);
    assert.ok(Math.hypot(Math.max(0,32-width/2),top-12)>9);
   }
  }
 }
});
test('four stars per quadrant retain readable diameters and clear both halo rings',()=>{
 const rows=['加速流入','流入放緩','流出放緩','加速流出'].flatMap(quadrant=>
  [0,.01,21.5,168.7].map(netAmount=>({name:quadrant+netAmount,netAmount,quadrant,y:10})));
 for(const width of [280,320,360,768]){
  const {nodes}=placeQuadrantBubbles(rows,true,width);
  assert.equal(nodes.length,16);
  assert.ok(nodes.every(n=>n.diameter>=50));
  assert.ok(bubbleSpacingPass(nodes,8));
 }
});

test('strategy list reports the local keyword only for a completed empty scan',()=>{
 assert.equal(scanMessage(false,false,false,0,0,0,'  聯發  '),'找不到『聯發』');
 for(const [loading,pending,suspended,hits] of [[true,false,false,0],[false,true,false,0],[false,true,true,0],[false,false,false,1]]){
  assert.doesNotMatch(scanMessage(loading,pending,suspended,1,2,hits,'聯發'),/找不到/);
 }
 assert.doesNotMatch(scanMessage(false,false,false,0,0,0,'   '),/找不到/);
});

test('signed logarithmic axes use the same projection for anchors and replay ticks',async()=>{
 const {flowScale}=await loadTS('lib/fund-bubble-layout.ts');
 const domain={amount:20,momentum:2,peak:156,changePeak:16};
 const {project,ticks}=flowScale(156,20);
 for(const {value,fraction} of ticks)assert.ok(Math.abs(project(value)-fraction)<1e-9);
 assert.ok(project(3.9)>3.9/156);
 const row={name:'A',quadrant:'流出放緩',netAmount:-156,acceleration:16,y:16};
 const render=(netAmount,acceleration)=>placeQuadrantBubbles([{...row,netAmount,acceleration}],true,420,0,domain);
 const large=render(-156,16),small=render(-3.9,2);
 assert.equal(large.nodes[0].anchorX,large.xTicks[0].position);
 assert.equal(large.nodes[0].anchorY,large.yTicks.at(-1).position);
 assert.ok(large.nodes[0].diameter>small.nodes[0].diameter*1.4);
 assert.deepEqual(large.xTicks,small.xTicks);
 assert.deepEqual(large.yTicks,small.yTicks);
 const mid=render(-25,4).nodes[0], shifted=render(-26,4.1).nodes[0];
 assert.ok(shifted.px<mid.px&&shifted.py<mid.py);
 const crossing=separateAnimatedBubbles([{...mid,px:210}], [mid], [shifted],420,400);
 assert.equal(crossing[0].px,210);
});
test('same basket is shown once, and a fifth hotspot can be brought into view',async()=>{
 const {distinctBaskets}=await loadTS('lib/fund-bubble-layout.ts');
 const rows=[['銅箔基板 CCL',['a','b']],['銅箔基板',['b','a']],['其他',['a','c']]];
 assert.deepEqual(distinctBaskets(rows,r=>r[1]),[rows[0],rows[2]]);
 const stars=[5,4,3,2,1].map(n=>({name:String(n),quadrant:'加速流入',netAmount:n,acceleration:n,y:n}));
 const shown=placeQuadrantBubbles(stars,true,320,0,undefined,undefined,'1').nodes;
 assert.equal(shown.length,4);
 assert.ok(shown.some(n=>n.name==='1')&&bubbleSpacingPass(shown));
});
test('heatmap labels fit the full line box or use a readable upright pair',async()=>{
 const {fitHeatmapLabel}=await loadTS('lib/heatmap-labels.ts');
 const ctx={measureText(s){return {width:s.length*Number(this.font.match(/(\d+)px/)[1])}}};
 const fit=(width,height)=>fitHeatmapLabel(ctx,{width,height},{name:'台灣公司',symbol:'1234'},String);
 assert.deepEqual(fit(12,14).labels,[]);
 assert.equal(fit(12,25).labels.map(t=>t.text).join(''),'台灣');
 for(const label of fit(30,14).labels)assert.ok(label.text.length>=2&&label.y+label.height<=13);
});
