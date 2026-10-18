import {build} from 'esbuild';import {readFileSync,writeFileSync,readdirSync,mkdirSync} from 'node:fs';import {resolve} from 'node:path';
const baseline=process.argv[2];if(!baseline)throw Error('Explicit baseline checkout required');
const template=readFileSync('preview/chart-mobile-template.tsx.template','utf8');
const css=readdirSync('dist/client/assets').filter(f=>f.endsWith('.css')).map(f=>readFileSync('dist/client/assets/'+f,'utf8')).join('\n');mkdirSync('tools',{recursive:true});
for(const phase of ['before','after']){
 const component=resolve(phase==='before'?baseline:process.cwd(),'components/stock/resonance-chart.tsx');
 const code=template.replaceAll('__COMPONENT__',component).replaceAll('__PHASE__',phase==='before'?'修改前':'修改後');
 const r=await build({stdin:{contents:code,resolveDir:resolve('preview'),loader:'tsx'},bundle:true,write:false,format:'iife',platform:'browser',target:'es2022',jsx:'automatic',minify:true,define:{'process.env.NODE_ENV':'"production"'},alias:{'@':phase==='before'?resolve(baseline):process.cwd()}});
 const js=r.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
 writeFileSync('tools/60m-mobile-'+phase+'.html',`<!doctype html><html lang="zh-Hant" data-premium-preview data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';connect-src 'none';img-src 'none';font-src 'none';base-uri 'none';form-action 'none'"><title>60 分 K 手機排版驗收</title><style>${css}</style></head><body><div id="root"></div><script>${js}</script></body></html>`);
}
console.log('Before/after offline chart previews built. Synthetic data only.');
