import test from 'node:test';import assert from 'node:assert/strict';import {loadRuntime} from './v2-runtime.mjs';
test('configuration rejection identifies only safe field codes and remains fail-closed',async()=>{
 const valid={STOCK_LENS_MODE:'locked',LOCKED_V2_MEMBER_BACKEND:'supabase',LOCKED_V2_SITE_ID:'appgprj_6ad569d4c89c8191a573bd4568f3bcda',LOCKED_V2_MEMBER_GATEWAY_URL:'https://hjlsuzqnomxfqpskposg.supabase.co/functions/v1/locked-v2-member-gateway',LOCKED_V2_GATEWAY_SECRET:'synthetic-test-only-minimum-thirty-two-characters'};
 const cases=[['STOCK_LENS_MODE','unlocked','SITE_MODE_CONFIGURATION_INVALID'],['LOCKED_V2_MEMBER_BACKEND','d1','SITE_MEMBER_BACKEND_INVALID'],['LOCKED_V2_SITE_ID','wrong-site','SITE_MEMBER_SITE_INVALID'],['LOCKED_V2_MEMBER_GATEWAY_URL','https://evil.invalid','SITE_MEMBER_ENDPOINT_INVALID'],['LOCKED_V2_GATEWAY_SECRET',undefined,'SITE_GATEWAY_SECRET_MISSING'],['LOCKED_V2_GATEWAY_SECRET','short-synthetic-value','SITE_GATEWAY_SECRET_TOO_SHORT']];
 const oldFetch=globalThis.fetch;let calls=0;globalThis.fetch=()=>{calls++;throw Error('UNEXPECTED_NETWORK')};try{
 for(const [key,value,code] of cases){globalThis.__v2env={...valid,[key]:value};const mode=await loadRuntime('lib/site-mode.ts',true);assert.throws(()=>mode.assertSiteConfiguration(),e=>e.status===503&&e.message===code&&!e.message.includes('synthetic'));}
 globalThis.__v2env=valid;assert.equal((await loadRuntime('lib/site-mode.ts',true)).assertSiteConfiguration(),'locked');assert.equal(calls,0);
 }finally{globalThis.fetch=oldFetch;}
});
