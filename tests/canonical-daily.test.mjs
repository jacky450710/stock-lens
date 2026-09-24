import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './load-ts.mjs';
const {canonicalDaily}=await loadTS('lib/canonical-daily.ts');
const b={date:'2025-01-02',open:10,high:12,low:9,close:11,volume:100};
test('daily validation rejects malformed or mismatched records',()=>{
 for(const patch of [{high:10},{low:12},{volume:-1},{open:0},{symbol:'9999'}])assert.throws(()=>canonicalDaily([{...b,...patch}],'2308','上市','test'));
});
test('latest complete replacement wins without mixing OHLCV or future bars',()=>{
 const updated={...b,open:20,high:23,low:19,close:22,volume:200};
 const s=canonicalDaily([b,updated,{...b,date:'2099-01-01'}],'2308','上市','test');
 assert.equal(s.length,1);assert.deepEqual([s[0].open,s[0].high,s[0].low,s[0].close,s[0].volume],[20,23,19,22,200]);
 assert.equal(s[0].turnoverValue,null);assert.equal(s[0].previousClose,null);
});
test('intraday is excluded, same bar becomes eligible only after completion',()=>{
 const input=[b,{...b,date:'2025-01-03'}];
 assert.equal(canonicalDaily(input,'2308','上市','test',new Date('2025-01-03T03:00:00Z')).at(-1).date,b.date);
 assert.equal(canonicalDaily(input,'2308','上市','test',new Date('2025-01-03T07:00:00Z')).at(-1).date,'2025-01-03');
});
test('verified TWSE close is eligible after 13:30 while an unverified same-day bar is not',()=>{
 const now=new Date('2026-09-24T05:38:00Z'),prior={...b,date:'2026-09-23'};
 const today={...b,date:'2026-09-24',open:20,high:23,low:19,close:22,volume:200};
 assert.equal(canonicalDaily([prior,{...today,source:'FinMind TaiwanStockPrice'}],'2308','上市','test',now).at(-1).date,'2026-09-23');
 const verified=canonicalDaily([prior,{...today,source:'TWSE MI_INDEX 指定交易日'}],'2308','上市','test',now).at(-1);
 assert.deepEqual([verified.date,verified.open,verified.high,verified.low,verified.close,verified.volume],['2026-09-24',20,23,19,22,200]);
});
