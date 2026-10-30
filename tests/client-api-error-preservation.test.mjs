import test from 'node:test';
import assert from 'node:assert/strict';
import {loadRuntime} from './v2-runtime.mjs';
const client=await loadRuntime('lib/stock-client-cache.ts',true),old=globalThis.fetch;
test.after(()=>{globalThis.fetch=old;});
test('stock request preserves safe server code and metadata without caching a rejected response',async()=>{let calls=0;globalThis.fetch=async()=>{calls++;return Response.json({error:'請先登入',errorCode:'LOGIN_REQUIRED'},{status:401});};for(let n=0;n<2;n++)await assert.rejects(()=>client.stockQuery('synthetic-code-preservation','/api/stock-summary?id=2330',{},10000),e=>e.status===401&&e.errorCode==='LOGIN_REQUIRED'&&e.message==='請先登入 [LOGIN_REQUIRED]');assert.equal(calls,2);});
test('unsafe error code never enters the displayed message',async()=>{globalThis.fetch=async()=>Response.json({error:'保留原訊息',errorCode:'invalid\ncookie'},{status:503});await assert.rejects(()=>client.stockQuery('synthetic-unsafe-code','/api/stock-summary?id=2330'),e=>e.status===503&&e.errorCode===null&&e.message==='保留原訊息');});
