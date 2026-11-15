// Offline generator: public official files in, hash commitments out. No network,
// secrets, database connection or recoverable market backup is written to Git.
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {build} from 'esbuild';
const args=process.argv.slice(2),get=name=>{const index=args.indexOf(name);if(index<0||!args[index+1])throw Error('Required '+name);return path.resolve(args[index+1]);};
const previous=fs.readFileSync(get('--previous')),current=fs.readFileSync(get('--current')),output=get('--output');
const built=await build({entryPoints:[path.resolve('lib/dated-market-enrichment.ts')],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'offline-runtime',setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'runtime',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const env={};'}));}}]});
const {makeDatedContract}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));const sha=value=>createHash('sha256').update(value).digest('hex');
const contract=await makeDatedContract(JSON.parse(previous),JSON.parse(current),sha(previous),sha(current),'ce5d4f04484e21a733b021e065f506efd2e701f527a7d174407a7e84f4f15f88');
fs.writeFileSync(output,JSON.stringify(contract));console.log(JSON.stringify({date:contract.date,previousDate:contract.previousDate,previousCount:contract.previousCount,referenceCount:contract.referenceCount,manifestSha256:sha(JSON.stringify(contract)),networkCalls:0,databaseWrites:0,containsPriceRows:false}));
