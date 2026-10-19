// Local QA only: bundle the existing LockedGate + actual StockHome fixture harness.
// No Site operations, credentials, external fetch, server or database.
import {build} from 'esbuild';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
let contents=readFileSync('preview/one-tap-ui.tsx','utf8');
if(!contents.includes('const locked=true;'))throw Error('Locked QA identity missing');
contents=contents.replace("import fixture from './fixture.json';", "import fixture from './fixture.json';\nimport {compactSnapshot} from '../tests/compact-chart-fixture';");
contents=contents.replace("else if(u.pathname==='/api/intraday'){status=503;body={error:'本地預覽未連線分鐘來源，資料不可用。',bars:[]};}","else if(u.pathname==='/api/intraday')body=compactSnapshot(id);");
const result=await build({stdin:{contents,loader:'tsx',resolveDir:resolve('preview'),sourcefile:'locked-integration-qa.tsx'},bundle:true,format:'iife',jsx:'automatic',write:false,outfile:'ui.js',define:{'process.env.NODE_ENV':'"production"'},minify:true,legalComments:'none'});
const js=result.outputFiles.find(f=>f.path.endsWith('.js')).text,css=result.outputFiles.find(f=>f.path.endsWith('.css')).text;
if(/<\/script/i.test(js))throw Error('Unsafe embedded script');
mkdirSync('work',{recursive:true});
writeFileSync('work/locked-existing-integration-preview.html',`<!doctype html><html lang="zh-Hant" data-premium-preview><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';connect-src 'none';img-src data:;font-src 'none';base-uri 'none';form-action 'none'"><title>Locked existing integration LOCAL synthetic QA</title><style>${css}</style></head><body><div id="root"></div><script>${js}</script></body></html>`);
console.log('Built current Locked UI for local synthetic browser QA only.');
