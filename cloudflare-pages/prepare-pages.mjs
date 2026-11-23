import {cp,mkdir,writeFile,rm,stat} from 'node:fs/promises';
import {resolve,relative} from 'node:path';import {createRequire} from 'node:module';
export async function preparePages(root,out){root=resolve(root);out=resolve(out);if(out===root||!relative(root,out)||relative(root,out).startsWith('..')||/(^|\/)data(\/|$)/.test(out))throw Error('UNSAFE_PAGES_OUTPUT');await stat(resolve(root,'dist/server/index.js'));await stat(resolve(root,'dist/client'));await rm(out,{recursive:true,force:true});await mkdir(out,{recursive:true});await cp(resolve(root,'dist/client'),out,{recursive:true});
 // Vinext multi-environment SSR chunks refer back to index.js. Bundle the graph
 // before Pages renames the entry module; copying chunks breaks that back-reference.
 const require=createRequire(resolve(root,'package.json')),{build}=require('esbuild');await build({entryPoints:[resolve(root,'dist/server/index.js')],outfile:resolve(out,'_worker.js'),bundle:true,format:'esm',platform:'neutral',target:'es2022',alias:{stream:'node:stream'},external:['cloudflare:workers','node:*'],logLevel:'warning'});
 // Vite's Workers deployment redirect has empty/default vars and is not a Pages config.
 await rm(resolve(root,'.wrangler/deploy/config.json'),{force:true});await writeFile(resolve(out,'_routes.json'),JSON.stringify({version:1,include:['/*'],exclude:[]}));return out;}
if(process.argv[1]?.endsWith('prepare-pages.mjs')&&process.argv[2])console.log(await preparePages(process.cwd(),process.argv[2]));
