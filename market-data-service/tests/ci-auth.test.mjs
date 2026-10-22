import test from 'node:test';import assert from 'node:assert/strict';
import {sqliteD1,load} from './helpers.mjs';
const auth=await load('auth'),client=await load('client');
function setup(){const f=sqliteD1();Object.assign(f.env,{CI_READER_KEY:'ci-reader-synthetic-'.padEnd(64,'r'),CI_UPDATER_KEY:'ci-updater-synthetic-'.padEnd(64,'u'),CI_ACCESS_UNTIL:String(Math.floor(Date.now()/1000)+600)});return f;}
const request=async(key,role,path='/v1/update-status',method='GET')=>new Request('https://test.invalid'+path,{method,headers:await client.signedHeaders(key,role,method,path,'')});
test('short-lived CI Reader and Updater authenticate independently without existing Updater credential',async()=>{
 const f=setup();try{assert.equal(f.env.UPDATER_KEY,undefined);await auth.authenticate(await request(f.env.CI_READER_KEY,'ci-reader'),'',f.env,'reader');await auth.authenticate(await request(f.env.CI_UPDATER_KEY,'ci-updater','/update/run','POST'),'',f.env,'updater');assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM request_nonces').get().n,2);}finally{f.sqlite.close();}
});
test('CI credentials cannot obtain Admin or swap Reader/Updater authority; zero rejected-request DB writes',async()=>{
 for(const [role,required,keyName] of [['ci-reader','admin','CI_READER_KEY'],['ci-updater','admin','CI_UPDATER_KEY'],['ci-reader','updater','CI_READER_KEY'],['ci-updater','reader','CI_UPDATER_KEY']]){
  const f=setup();try{const before=f.sqlite.prepare('SELECT total_changes() n').get().n;await assert.rejects(()=>request(f.env[keyName],role).then(r=>auth.authenticate(r,'',f.env,required)),e=>e.status===401);assert.equal(f.sqlite.prepare('SELECT total_changes() n').get().n,before);}finally{f.sqlite.close();}
 }
});
test('missing/expired/overlong CI validity and key aliases fail before DB access',async()=>{
 for(const change of [{CI_ACCESS_UNTIL:undefined},{CI_ACCESS_UNTIL:'0'},{CI_ACCESS_UNTIL:String(Math.floor(Date.now()/1000)-1)},{CI_ACCESS_UNTIL:String(Math.floor(Date.now()/1000)+11000)},{CI_READER_KEY:undefined},{CI_UPDATER_KEY:'same',CI_READER_KEY:'same'}]){
  const f=setup();try{Object.assign(f.env,change);const r=await request('s'.repeat(64),'ci-reader');const before=f.sqlite.prepare('SELECT total_changes() n').get().n;await assert.rejects(()=>auth.authenticate(r,'',f.env,'reader'));assert.equal(f.sqlite.prepare('SELECT total_changes() n').get().n,before);}finally{f.sqlite.close();}
 }
});
test('forged CI HMAC, replay and updater rate limits remain enforced',async()=>{
 const f=setup();try{const before=f.sqlite.prepare('SELECT total_changes() n').get().n;await assert.rejects(()=>request('wrong'.repeat(16),'ci-reader').then(r=>auth.authenticate(r,'',f.env,'reader')),e=>e.status===401);assert.equal(f.sqlite.prepare('SELECT total_changes() n').get().n,before);
 const r=await request(f.env.CI_READER_KEY,'ci-reader');await auth.authenticate(r,'',f.env,'reader');await assert.rejects(()=>auth.authenticate(r,'',f.env,'reader'),e=>e.status===409);
 for(let i=0;i<2;i++)await auth.authenticate(await request(f.env.CI_UPDATER_KEY,'ci-updater','/update/run','POST'),'',f.env,'updater');await assert.rejects(()=>request(f.env.CI_UPDATER_KEY,'ci-updater','/update/run','POST').then(r=>auth.authenticate(r,'',f.env,'updater')),e=>e.status===429);
 }finally{f.sqlite.close();}
});
test('existing regular Reader/Admin remain valid, CI secret cannot masquerade as regular Reader',async()=>{
 const f=setup();try{await auth.authenticate(await request(f.env.READER_KEY,'reader'),'',f.env,'reader');await auth.authenticate(await request(f.env.ADMIN_KEY,'admin','/admin/jobs'),'',f.env,'admin');await assert.rejects(()=>request(f.env.CI_READER_KEY,'reader').then(r=>auth.authenticate(r,'',f.env,'reader')),e=>e.status===401);}finally{f.sqlite.close();}
});
