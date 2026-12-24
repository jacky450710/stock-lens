import assert from 'node:assert/strict';
import test from 'node:test';
import {loadTS} from './load-ts.mjs';

const {
 defaultResultFilters,groupScreenResults,latestResultQuotes,passesResultQuoteFilters,
 resultStockKey,screenResultIndustry,updateResultFilters,
}=await loadTS('lib/screen-result-filters.ts');

const date='2026-12-22';
const quote=(symbol,shares,values={})=>({symbol,market:'TWSE',date,close:102,previousClose:100,pct:2,shares,...values});

test('groups the post-filter matching results by official industry across markets',()=>{
 const rows=[quote('2330',500000),quote('5347',300000,{market:'TPEx'}),quote('6446',400000),quote('2515',299999)];
 const industries={'TWSE:2330':'半導體業','TPEx:5347':'半導體業','TWSE:2515':'建材營造'};
 const industryFor=row=>screenResultIndustry(row,industries);
 const all=groupScreenResults(rows,null,industryFor);
 assert.equal(all.groups[0][0],'半導體業');
 assert.deepEqual(new Map(all.groups),new Map([['半導體業',2],['建材營造',1],['未分類',1]]));
 const liquid=rows.filter(row=>passesResultQuoteFilters(row,{...defaultResultFilters,minimumLots:300}));
 const retained=groupScreenResults(liquid,'半導體業',industryFor);
 assert.deepEqual(retained.rows.map(row=>row.symbol),['2330','5347']);
 assert.equal(retained.groups.reduce((total,[,count])=>total+count,0),3);
 const gone=groupScreenResults(liquid,'建材營造',industryFor);
 assert.equal(gone.industry,null);
 assert.deepEqual(gone.rows,liquid);
});

test('shares convert to lots at each exact boundary and missing volume never becomes zero',()=>{
 for(const minimumLots of [300,500,1000]){
  const filters={...defaultResultFilters,minimumLots};
  assert.equal(passesResultQuoteFilters(quote('2330',minimumLots*1000),filters),true);
  assert.equal(passesResultQuoteFilters(quote('2330',minimumLots*1000-1),filters),false);
  for(const shares of [0,null,undefined,NaN,'1000000']){
   assert.equal(passesResultQuoteFilters(quote('2330',shares),filters),false);
  }
 }
 assert.equal(passesResultQuoteFilters(undefined,defaultResultFilters),true);
 assert.equal(passesResultQuoteFilters(quote('2330',null),defaultResultFilters),true);
});

test('only latest-day official quotes affect volume and limit exclusion',()=>{
 const latest=quote('2330',300000);
 const old=quote('5347',900000,{date:'2026-12-21',close:110,pct:10});
 const limit=quote('6446',700000,{close:110,high:110,pct:10});
 const snapshot={quoteDate:date,quotes:[latest,old,limit]};
 const quotes=latestResultQuotes(snapshot);
 const filters={...defaultResultFilters,minimumLots:300,excludeLimitUp:true};
 assert.deepEqual([...quotes.keys()],[resultStockKey(latest),resultStockKey(limit)]);
 assert.equal(passesResultQuoteFilters(quotes.get(resultStockKey(old)),filters),false);
 assert.equal(passesResultQuoteFilters(latest,filters),true);
 assert.equal(passesResultQuoteFilters(limit,filters),false);
 assert.equal(passesResultQuoteFilters({...limit,previousClose:null,change:10},filters),false);
 assert.equal(passesResultQuoteFilters({...limit,close:109.5},filters),true);
 assert.equal(passesResultQuoteFilters({...limit,close:90,pct:-10},filters),true);
 assert.equal(passesResultQuoteFilters({...limit,changeComparisonOnly:true},filters),true);
 assert.equal(passesResultQuoteFilters({...limit,shares:0},{...defaultResultFilters,excludeLimitUp:true}),true);
 assert.deepEqual([...latestResultQuotes({quotes:snapshot.quotes}).keys()],[resultStockKey(latest),resultStockKey(limit)]);
});

test('tapping the same chip toggles it and clear resets all quick-filter state',()=>{
 let state=updateResultFilters(defaultResultFilters,{type:'volume',value:500});
 state=updateResultFilters(state,{type:'limit'});
 state=updateResultFilters(state,{type:'industry',value:'半導體業'});
 assert.deepEqual(state,{minimumLots:500,excludeLimitUp:true,industry:'半導體業'});
 assert.equal(updateResultFilters(state,{type:'industry',value:'半導體業'}).industry,null);
 assert.equal(updateResultFilters(state,{type:'industry',value:null}).industry,null);
 assert.deepEqual(updateResultFilters(state,{type:'reset'}),defaultResultFilters);
});
