import {mkdir,writeFile} from 'node:fs/promises';
const source=process.env.SOURCE_URL||'https://stock-lens-unlocked-jacky.pages.dev',base=process.env.LOCKED_URL||'https://stock-lens-locked-jacky.pages.dev',report={url:base,sourcePassed:false,lockedPublicReady:false,authenticatedMemberTested:false,checks:[]};
const get=async path=>{const r=await fetch(base+path,{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(20000)});const text=await r.text();return {status:r.status,text};};
try{
 const s=await fetch(source+'/api/runtime-status',{signal:AbortSignal.timeout(20000)}),h=await s.json();if(!s.ok||!h.ready)throw Error('SOURCE_NOT_READY');report.sourcePassed=true;
 let home;for(let n=0;n<20;n++){try{home=await get('/');break;}catch(e){if(n===19)throw e;await new Promise(r=>setTimeout(r,3000));}}let error;try{error=JSON.parse(home.text).errorCode;}catch{}report.checks.push({name:'Locked homepage',status:home.status,errorCode:error||null});const homeReady=home.status===200&&/Stock Lens|股析/.test(home.text)&&home.text.includes('<html');
 const mode=await get('/api/mode');let j;try{j=JSON.parse(mode.text);}catch{throw Error('LOCKED_MODE_NOT_JSON');}report.checks.push({name:'Locked anonymous mode',status:mode.status,mode:j.mode,errorCode:j.errorCode||null});const modeReady=mode.status===200&&j.mode==='unauthorized';
 const denied=await get('/api/today-dashboard?meta=1');report.checks.push({name:'Anonymous market API denied',status:denied.status});if(!homeReady)throw Error(error||'LOCKED_HOME_HTTP_'+home.status);if(!modeReady)throw Error(j.errorCode||'LOCKED_MODE_NOT_UNAUTHORIZED');if(![401,403].includes(denied.status))throw Error('LOCKED_ANONYMOUS_NOT_DENIED');report.lockedPublicReady=true;
}catch(e){report.error=e.message;report.cause=e.cause?.code||null;process.exitCode=1;}
finally{await mkdir('pages-verification',{recursive:true});await writeFile('pages-verification/locked-report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));}
