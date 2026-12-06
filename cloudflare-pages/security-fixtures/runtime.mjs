import {createRequire} from 'node:module';const require=createRequire(process.cwd()+'/package.json'),{build}=require('esbuild');
export async function loadRuntime(path,fresh=false){
 const r=await build({entryPoints:[path],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'pages-isolated-runtime',setup(b){
  b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'runtime',namespace:'mock'}));
  b.onResolve({filter:/^next\/server$/},()=>({path:'next-server',namespace:'framework'}));
  b.onLoad({filter:/.*/,namespace:'framework'},()=>({contents:"import {createRequire} from 'node:module';const s=createRequire(process.cwd()+'/package.json')('next/server');export const NextRequest=s.NextRequest;export const NextResponse=s.NextResponse;",loader:'js'}));
  b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const env=globalThis.__v2env;export function waitUntil(){throw Error("UNEXPECTED_BACKGROUND_WORK")}',loader:'js'}));
  b.onLoad({filter:/market-reader-protocol\.ts$/},async a=>({contents:(await (await import('node:fs/promises')).readFile(a.path,'utf8')).replaceAll('https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site','https://stock-lens-unlocked-jacky.pages.dev'),loader:'ts'}));
 }}]});
 return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64')+(fresh?'#'+crypto.randomUUID():''));
}
