// Packages code + separately reviewed static migrations. Never opens any DB.
import {readFileSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const output=resolve(process.argv[2]||'work/candidate-package');
execFileSync(process.execPath,['candidate/preflight.mjs'],{stdio:'inherit'});
assert.equal(execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim(),'','Commit candidate before packaging');
const commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
mkdirSync(output,{recursive:true});
const archive=join(output,'stock-lens-locked-v2-candidate.tar.gz');
execFileSync('tar',['-czf',archive,'.openai/hosting.json','dist/server','dist/client']);
const names=execFileSync('tar',['-tf',archive],{encoding:'utf8'}).split('\n');
assert(!names.some(name=>name.endsWith('.sql')||name.includes('/drizzle/')));
const files=readdirSync('drizzle-v2').filter(x=>x.endsWith('.sql')).sort();
// Python standard library creates a ZIP of tracked static files, not a database dump.
execFileSync('python',['-c','import sys,zipfile,pathlib; root=pathlib.Path("drizzle-v2"); z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_DEFLATED); [z.write(root/f,"migrations/"+f) for f in sys.argv[2:]]; z.close()',join(output,'stock-lens-locked-v2-schema.zip'),...files]);
const sha=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
const manifest={commit,targetSiteId:'appgprj_6ad569d4c89c8191a573bd4568f3bcda',deploymentReady:false,deployed:false,databaseIsolation:'not-platform-verified',sourceGrant:'not-production-verified',automaticMigrations:0,containsMemberRows:false,containsSecrets:false,artifact:{file:'stock-lens-locked-v2-candidate.tar.gz',sha256:sha(archive)},manualSchema:{file:'stock-lens-locked-v2-schema.zip',sha256:sha(join(output,'stock-lens-locked-v2-schema.zip')),migrations:files.map(file=>({file,sha256:sha('drizzle-v2/'+file)}))}};
writeFileSync(join(output,'candidate-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
writeFileSync(join(output,'README.txt'),'LOCKED V2 CANDIDATE — NOT DEPLOYED\n\nApp archive contains a logical DB binding for Probe, not a verified hosted database UUID. Do not save/deploy until new D1 isolation is proven. No automatic migrations are packaged. The schema ZIP contains the existing 10 static migration files, including public ETF reference seeds, and no exported member data. Apply only after independent database verification and explicit authorization. New market Reader client authorization and newly issued credentials are also required; do not copy production secrets. Probe v3 remains unchanged.\n\nCommit: '+commit+'\n');
console.log(JSON.stringify({commit,output,deployArtifact:archive,schemaFiles:files.length,deployed:false}));
