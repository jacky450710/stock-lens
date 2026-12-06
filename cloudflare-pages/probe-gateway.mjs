import {mkdir,writeFile} from 'node:fs/promises';
const url='https://hjlsuzqnomxfqpskposg.supabase.co/functions/v1/locked-v2-member-gateway';
const report={authenticated:false,databaseWritesAttempted:false,checks:[]};
for(const id of [null,'pages-v1','invalid-key-id']){
 const r=await fetch(url,{method:'POST',redirect:'manual',headers:{'Content-Type':'application/json',...(id!==null?{'X-Stock-Lens-Gateway-Key':id}:{})},body:'{}',signal:AbortSignal.timeout(20000)}),j=await r.json();
 report.checks.push({keyId:id||'legacy',status:r.status,error:j.error});
 if(id===null&&r.status!==401)throw Error('LEGACY_SIGNATURE_GUARD_NOT_READY');
 if(id==='pages-v1'&&![401,503].includes(r.status))throw Error('PAGES_SIGNATURE_GUARD_UNEXPECTED');
 if(id==='pages-v1'&&r.status===503&&j.error!=='GATEWAY_PAGES_NOT_CONFIGURED')throw Error('PAGES_KEY_CHANNEL_NOT_DEPLOYED');
 if(id==='invalid-key-id'&&r.status!==401)throw Error('UNKNOWN_KEY_ACCEPTED');
}
await mkdir('pages-verification',{recursive:true});await writeFile('pages-verification/gateway-report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
