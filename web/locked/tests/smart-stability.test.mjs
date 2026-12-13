import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {loadTS} from './load-ts.mjs';

test('only one cold ranking preview and no intermediate or incomplete replacement of a complete ranking',async t=>{
 const client=await loadTS('lib/nas-analytics-client.ts');
 const date='2026-11-30',total=22;
 let generationId='first',fail=false;
 const visible=new Set(),beforeCorrection=[];
 const quotes=Array.from({length:total},(_,i)=>({symbol:String(2300+i),market:'TWSE',date,close:100,name:String(i)}));
 t.mock.method(globalThis,'fetch',async path=>{
  const query=new URL(path,'https://offline.invalid').searchParams;
  const current=client.getNasAnalyticsState();
  visible.add(current.stocks);
  if(query.has('meta'))return Response.json({generationId});
  if(query.has('roots'))return Response.json({generationId,totalShards:total,snapshot:{
   generationId,date,calendar:[date],calendarByMarket:{TWSE:[date]},quotes,sectors:[],masterCount:total,
  }});
  if(query.get('screen')==='t86'){
   beforeCorrection.push(current.loaded);
   return Response.json({asOf:date,records:[]});
  }
  const index=Number(query.get('cursor'));
  if(fail&&index===18)return Response.json({generationId:'wrong-generation',stocks:[]});
  const {market,symbol}=quotes[index];
  return Response.json({generationId,stocks:[{symbol,market,sourceGeneration:generationId,
   days:[{date,foreign:10,trust:5,dealer:1,total:16}]}]});
 });
 await client.refreshNasAnalytics(true);
 assert.deepEqual([...visible].map(rows=>rows.length).filter(Boolean),[12]);
 assert.deepEqual(beforeCorrection,[12]);
 const complete=client.getNasAnalyticsState();
 assert.equal(complete.stocks.length,total);
 for(fail of [true,false]){
  visible.clear();
  generationId='second';
  await client.refreshNasAnalytics(true);
  assert.equal(visible.size,1);
  assert.equal([...visible][0],complete.stocks);
  const result=client.getNasAnalyticsState();
  assert.equal(result.snapshot.generationId,fail?'first':'second');
  assert.equal(result.loading,false);
  assert.equal(Boolean(result.error),fail);
 }
});

test('theme class and color scheme agree before hydration with either saved or system preference',async()=>{
 const {premiumThemeBootstrap}=await loadTS('preview/premium-theme-policy.ts');
 for(const [saved,light,expected] of [['dark',true,'dark'],['light',false,'light'],[null,true,'light'],[null,false,'dark']]){
  const classes=new Set(['dark','light','existing']);
  const root={classList:{toggle:(key,value)=>value?classes.add(key):classes.delete(key)},dataset:{},style:{}};
  vm.runInNewContext(premiumThemeBootstrap,{document:{documentElement:root,querySelector:()=>null},
   localStorage:{getItem:()=>saved},window:{matchMedia:()=>({matches:light})}});
  assert.equal(root.dataset.theme,expected);
  assert.equal(root.style.colorScheme,expected);
  assert.deepEqual(classes,new Set(['existing',expected]));
 }
});
