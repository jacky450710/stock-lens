import {build} from 'esbuild';import {readFileSync,writeFileSync,readdirSync,mkdirSync} from 'node:fs';import {resolve} from 'node:path';
const baseline=process.argv[2];if(!baseline)throw Error('Explicit deployed baseline checkout required');
const css=readdirSync('dist/client/assets').filter(f=>f.endsWith('.css')).map(f=>readFileSync('dist/client/assets/'+f,'utf8')).join('\n');mkdirSync('tools',{recursive:true});
for(const scene of ['technical','decision'])for(const phase of ['before','after']){
 const root=phase==='before'?resolve(baseline):process.cwd();let code=readFileSync('preview/compact-'+scene+'.tsx.template','utf8');
 code=code.replaceAll('__THEME__',root+'/preview/premium-theme.tsx').replaceAll('__STOCK_HOME__',root+'/components/stock/stock-home.tsx').replaceAll('__LOCKED_GATE__',root+'/components/member/member-portal.tsx').replaceAll('__COMPONENT__',root+'/components/stock/resonance-chart.tsx').replaceAll('__PHASE__',phase==='before'?'正式基準／修改前':'緊湊V2／修改後');
 const b=await build({stdin:{contents:code,resolveDir:resolve('preview'),loader:'tsx'},bundle:true,write:false,outfile:'preview.js',format:'iife',platform:'browser',target:'es2022',jsx:'automatic',minify:true,define:{'process.env.NODE_ENV':'"production"'},alias:{'@':root}});
 const js=b.outputFiles.find(f=>f.path.endsWith('.js')).text.replace(/<\/script/gi,'<\\/script');
 writeFileSync('tools/compact-'+scene+'-'+phase+'.html',`<!doctype html><html lang="zh-Hant" data-premium-preview data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';connect-src 'none';img-src data:;font-src 'none';base-uri 'none';form-action 'none'"><title>60分K 緊湊V2 離線驗收</title><style>${css}</style></head><body><div id="root"></div><script>${js}</script></body></html>`);
}
console.log('Offline technical/decision before/after built; no production requests.');
