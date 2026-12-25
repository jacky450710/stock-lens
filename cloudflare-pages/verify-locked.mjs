import {mkdir,writeFile,readFile} from 'node:fs/promises';
const source=process.env.SOURCE_URL||'https://stock-lens-unlocked-jacky.pages.dev',base=process.env.LOCKED_URL||'https://stock-lens-locked-jacky.pages.dev',report={url:base,sourcePassed:false,lockedPublicReady:false,authenticatedMemberTested:false,checks:[]};
const get=async(path,headers={})=>{const r=await fetch(base+path,{headers,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(20000)});const text=await r.text();return {status:r.status,text,cacheControl:r.headers.get('Cache-Control'),edgeCache:r.headers.get('X-Edge-Cache')};};
try{
 const s=await fetch(source+'/api/runtime-status',{signal:AbortSignal.timeout(20000)}),h=await s.json();if(!s.ok||!h.ready)throw Error('SOURCE_NOT_READY');report.sourcePassed=true;
 let home;for(let n=0;n<20;n++){try{home=await get('/');break;}catch(e){if(n===19)throw e;await new Promise(r=>setTimeout(r,3000));}}let error;try{error=JSON.parse(home.text).errorCode;}catch{}report.checks.push({name:'Locked homepage',status:home.status,errorCode:error||null});const homeReady=home.status===200&&/Stock Lens|股析/.test(home.text)&&home.text.includes('<html');
 const assets=[...home.text.matchAll(/(?:src|href)="(\/assets\/[^"?]+\.(?:js|css))"/g)].map(x=>x[1]);if(!assets.length)throw Error('LOCKED_NO_CLIENT_ASSETS');
 for(const path of [...new Set(assets)]){const asset=await get(path);if(asset.status!==200||/^\s*</.test(asset.text))throw Error('LOCKED_ASSET_NOT_SERVED:'+path+':'+asset.status);}report.checks.push({name:'Locked client hydration assets served',assets:assets.length,status:200});
 const anonymousMember=await get('/api/member?open=1');report.checks.push({name:'Anonymous member profile finishes with login required',status:anonymousMember.status});if(anonymousMember.status!==401)throw Error('LOCKED_ANONYMOUS_MEMBER_NOT_DENIED');
 const mode=await get('/api/mode');let j;try{j=JSON.parse(mode.text);}catch{throw Error('LOCKED_MODE_NOT_JSON');}report.checks.push({name:'Locked anonymous mode',status:mode.status,mode:j.mode,errorCode:j.errorCode||null});const modeReady=mode.status===200&&j.mode==='unauthorized';
 const modeMethodStarted=performance.now();
 const modeMethod=await fetch(base+'/api/mode',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',
  redirect:'manual',signal:AbortSignal.timeout(5000)});
 const modeError=await modeMethod.json();
 report.checks.push({name:'Locked mode POST denied',status:modeMethod.status,ms:Math.round(performance.now()-modeMethodStarted)});
 if(modeMethod.status!==405||modeMethod.headers.get('Allow')!=='GET, HEAD, OPTIONS'||
    modeMethod.headers.get('Cache-Control')!=='private, no-store'||modeError.errorCode!=='METHOD_NOT_ALLOWED')
  throw Error('LOCKED_MODE_METHOD_NOT_DENIED');
 for(const path of ['/api/today-dashboard?meta=1','/api/today-dashboard?screen=ma-cross-market','/api/today-dashboard?screen=hot-history-market','/api/today-dashboard?screen=hot-trends&date=2026-12-22&symbols=TWSE%3A2330']){
  const denied=await get(path);
  report.checks.push({name:'Anonymous market API denied',path,status:denied.status,cacheControl:denied.cacheControl,edgeCache:denied.edgeCache});
  if(denied.status!==401||denied.cacheControl!=='private, no-store'||denied.edgeCache!=='BYPASS')throw Error('LOCKED_ANONYMOUS_CACHE_BOUNDARY');
 }
 if(!homeReady)throw Error(error||'LOCKED_HOME_HTTP_'+home.status);if(!modeReady)throw Error(j.errorCode||'LOCKED_MODE_NOT_UNAUTHORIZED');report.lockedPublicReady=true;
 const fake='00000000-0000-4000-8000-000000000000'.repeat(2),session=await get('/api/member',{Cookie:'__Host-stock_lens_session=v1.'+fake+'.'+'0'.repeat(64)});let refusal;try{refusal=JSON.parse(session.text);}catch{}report.checks.push({name:'Forged Pages session signature rejected',status:session.status,errorCode:refusal?.errorCode||null});if(session.status!==401||refusal?.errorCode!=='LOGIN_REQUIRED')throw Error('PAGES_FORGED_SESSION_NOT_DENIED');report.forgedSessionRejected=true;
 const setup=JSON.parse(await readFile('pages-verification/locked-bootstrap.json','utf8'));report.readerSecretConfigured=setup.configuredSecrets?.LOCKED_V2_READER_SECRET===true;report.directR2BindingConfigured=setup.directR2BindingConfigured===true;if(!report.directR2BindingConfigured)throw Error('LOCKED_R2_BINDING_NOT_CONFIGURED');
}catch(e){report.error=e.message;report.cause=e.cause?.code||null;process.exitCode=1;}
finally{await mkdir('pages-verification',{recursive:true});await writeFile('pages-verification/locked-report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));}
