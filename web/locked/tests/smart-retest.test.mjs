import assert from 'node:assert/strict';
import test from 'node:test';
import {loadTS} from './load-ts.mjs';
const {scanMessage,suggestRelaxation,marketCount}=await loadTS('lib/screen-feedback.ts');
const {placeQuadrantBubbles}=await loadTS('lib/fund-bubble-layout.ts');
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
