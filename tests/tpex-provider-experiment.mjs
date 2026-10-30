/** Test-only entry. Explicit transport DI; never imported by a Worker/production route. */
import {build} from 'esbuild';
import {resolve} from 'node:path';
const slots=new Map();
globalThis.__stockLensTpexExperiments=slots;
export async function tpexProviderExperiment(upstream,options={}){
 if(typeof upstream!=='function')throw Error('ISOLATED_TRANSPORT_REQUIRED');
 const id=crypto.randomUUID(),key=JSON.stringify(id),absolute=name=>JSON.stringify(resolve('lib/'+name+'.ts'));
 slots.set(id,{upstream,options});
 try{
  const output=await build({stdin:{contents:`export {officialOnline} from ${absolute('official-online-market')};export {tpexMonthlyLatest} from ${absolute('tpex-quote-history')};export {institutionalSource} from ${absolute('institutional-source')};export {normalizeTpexDay} from ${absolute('institutional-tpex-history')};`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'isolated-tpex-provider-transport',setup(b){
   b.onResolve({filter:/^\//,namespace:'tpex-experiment'},args=>({path:args.path,namespace:'file'}));
   b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'tpex-experiment'}));
   for(const name of ['official-fetch','official-public-read'])b.onResolve({filter:new RegExp('^\\./'+name+'$')},()=>({path:name,namespace:'tpex-experiment'}));
   b.onLoad({filter:/.*/,namespace:'tpex-experiment'},({path})=>{
    if(path==='env')return {contents:'export const env={};',loader:'js'};
    const common=`import {createTpexHeaderFetch} from ${absolute('tpex-request-headers')};const slot=globalThis.__stockLensTpexExperiments.get(${key});const transport=createTpexHeaderFetch(slot.upstream,slot.options);`;
    return {contents:common+(path==='official-fetch'?`import {fetchOfficialJson as actual} from ${absolute('official-fetch')};export const fetchOfficialJson=(url,init)=>actual(url,init,transport);`:`import {createOfficialPublicReader} from ${absolute('official-public-read')};export const officialPublicRead=createOfficialPublicReader(transport);`),loader:'js'};
   });
  }}]});
  const provider=await import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].text).toString('base64')+'#'+id);
  return {provider,close(){slots.delete(id);}};
 }catch(error){slots.delete(id);throw error;}
}
