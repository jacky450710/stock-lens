// Isolated current Gateway contract. No hosted Supabase, D1, secrets or real HTTP.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';const require=createRequire(process.cwd()+'/package.json'),{build}=require('esbuild');
const {PGlite}=require('@electric-sql/pglite');
import {loadRuntime} from './runtime.mjs';
export const SITE='appgprj_6ad569d4c89c8191a573bd4568f3bcda';
export const ORIGIN='https://isolated.example';
const secret='synthetic-security-test-key-not-a-runtime-secret';
const gateway='https://hjlsuzqnomxfqpskposg.supabase.co/functions/v1/locked-v2-member-gateway';
export async function securityFixture(){
 const oldFetch=globalThis.fetch,pg=new PGlite();
 await pg.exec(readFileSync(new URL('./baseline.sql',import.meta.url),'utf8'));
 await pg.exec(readFileSync(new URL('./gateway.sql',import.meta.url),'utf8'));
 await pg.exec(readFileSync(new URL('../../supabase/functions/locked-v2-member-gateway/admin-email-verification.sql',import.meta.url),'utf8'));
 await pg.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false)");
 const built=await build({entryPoints:['../../supabase/functions/locked-v2-member-gateway/handler.ts'],bundle:true,format:'esm',platform:'node',write:false});
 const {createGateway}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
 const handle=createGateway(()=>({secret,pagesSecret:secret}),async(op,p)=>{try{return (await pg.query('select public.locked_v2_gateway($1,$2,$3) as data',[SITE,op,p])).rows[0].data}catch(e){throw Object.assign(Error('ISOLATED_RPC_REJECTED'),{safeCode:e.message.includes('duplicate key')?'EMAIL_REGISTERED':e.message})}});
 const env={STOCK_LENS_MODE:'locked',LOCKED_V2_MEMBER_BACKEND:'supabase',LOCKED_V2_SITE_ID:SITE,LOCKED_V2_GATEWAY_SECRET:secret,LOCKED_V2_MEMBER_GATEWAY_URL:gateway,LOCKED_V2_MARKET_READS_ENABLED:'1',LOCKED_V2_MARKET_READER_URL:'https://stock-lens-unlocked-jacky.pages.dev/api/locked-v2-market-reader',LOCKED_V2_READER_SECRET:'synthetic-independent-market-reader-secret'};
 let d1=0,source=0;const operations=[];Object.defineProperty(env,'DB',{get(){d1++;throw Error('UNEXPECTED_D1')}});globalThis.__v2env=env;
 globalThis.fetch=async(input,init)=>{if(String(input)!==gateway)source++;assert.equal(String(input),gateway,'only actual Gateway may be called');operations.push(JSON.parse(init.body).operation);return handle(new Request(input,init));};
 const adapter=await loadRuntime('lib/locked-v2-postgres-member-adapter.ts',true);
 const member=await loadRuntime('lib/membership.ts',true),access=await loadRuntime('lib/locked-request-access.ts',true);
 const req=(path,cookie='',method='GET',body,headers={})=>new Request(ORIGIN+path,{method,headers:{cookie,origin:ORIGIN,...headers},...(body?{body:JSON.stringify(body)}:{})});
 const signup=async(email)=>{const r=await adapter.credentials('register',email,'Synthetic-password-2026');return {...r,tokenCookie:r.cookie.split(';')[0]};};
 const footprint=async()=>({analyses:(await pg.query('select count(*)::integer as n from locked_v2.member_analyses')).rows[0].n,history:(await pg.query('select count(*)::integer as n from locked_v2.analysis_history')).rows[0].n,members:JSON.stringify((await pg.query('select id,role,status,credits,suspended,expires_at from locked_v2.members order by id')).rows),d1,source});
 return {pg,env,member,access,adapter,req,signup,operations,footprint,async close(){globalThis.fetch=oldFetch;await pg.close();}};
}
