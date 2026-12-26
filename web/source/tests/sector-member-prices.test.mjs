import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './load-ts.mjs';

const {FUND_SECTORS}=await loadTS('lib/fund-sector-registry.ts');
const model=await loadTS('lib/fund-sector-model.ts');
const {nasFundFlow,sectorMemberPrices}=await loadTS('lib/nas-fund-flow.ts');

test('member prices use the official quote day even when the flow is a day behind or absent',()=>{
 const group=FUND_SECTORS[0], [up,down,flat,missing]=group.ids;
 const date='2026-12-22', quoteDate='2026-12-23';
 const quotes=group.ids.map((symbol,i)=>({symbol,market:i%2?'TPEx':'TWSE',date:quoteDate,close:100,pct:1}));
 const snapshot={generationId:'current',date,quoteDate,quotes,calendar:[date]};
 const stocks=quotes.map(({symbol,market})=>({symbol,market,days:[{date,foreign:42,trust:1,dealer:-3,total:40}]}));
 const quote=id=>snapshot.quotes.find(q=>q.symbol===id);
 Object.assign(quote(up),{close:105,pct:5,change:5});
 Object.assign(quote(down),{close:98,pct:null,previousClose:100});
 Object.assign(quote(flat),{close:90,pct:0,change:0});
 Object.assign(quote(missing),{date:'2026-12-21'});
 stocks.find(stock=>stock.symbol===up).days=[];
 const flow=nasFundFlow(snapshot,stocks);
 const detail=model.sectorFlowDetail(group.name,flow.days,flow.date,1);
 const base=detail.members.filter(m=>[up,down,flat,missing].includes(m.id));
 assert.ok(base.every(m=>m.changePct===null));
 const rows=sectorMemberPrices(base,snapshot,stocks);
 assert.deepEqual(rows.map(m=>[m.net,m.amount]),base.map(m=>[m.net,m.amount]));
 assert.deepEqual(model.sortSectorMembers(rows,'change').map(m=>[m.id,m.price,m.change,m.changePct]),[
  [up,105,5,5],[flat,90,0,0],[down,98,-2,-2],[missing,null,null,null],
 ]);
 assert.equal(rows.find(m=>m.id===up).priceDate,snapshot.quoteDate);
 assert.ok(sectorMemberPrices(base,snapshot,stocks,flow.date).every(m=>m.price===null&&m.changePct===null));
});

test('stock price fallback respects market, generation, date and the actual close, never an estimated flow price',()=>{
 const date='2026-12-23', generationId='current', symbol='2330';
 const members=[{id:symbol,price:688,priceDate:date,changePct:null}];
 const shard={symbol,market:'TWSE',sourceGeneration:generationId,quote:{date,close:688,pct:-1.71}};
 const quote={symbol,market:'TWSE',date,close:688,pct:null};
 const read=(row,stock=shard)=>sectorMemberPrices(members,{date,generationId,quotes:row?[row]:[]},[stock])[0];
 assert.equal(read({...quote,change:-12}).changePct,-12/700*100);
 assert.equal(read(quote).changePct,-1.71);
 assert.equal(read(null).changePct,-1.71);
 assert.equal(read({...quote,pct:0}).changePct,0);
 assert.equal(read({...quote,pct:6,market:'TPEx'}).changePct,-1.71);
 assert.equal(read({...quote,close:690}).changePct,null);
 assert.equal(read(quote,{...shard,sourceGeneration:'old'}).changePct,null);
 assert.equal(read(null,{...shard,quote:{...shard.quote,date:'2026-12-22'}}).price,null);
 assert.equal(read({...quote,close:null,pct:5},{...shard,quote:null}).price,null);
});
