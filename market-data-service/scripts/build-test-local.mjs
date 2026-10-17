// Offline artifact only. Deliberately does NOT invoke `wrangler deploy`, even --dry-run.
import {build} from 'esbuild';
import {resolve} from 'node:path';
import {readConfigs,checkPolicy} from './check-test-config.mjs';
const configs=await readConfigs(),report=checkPolicy(configs),service=resolve(import.meta.dirname,'..');
await build({entryPoints:[resolve(service,'src/index.ts')],bundle:true,format:'esm',platform:'browser',target:'es2022',outfile:resolve(service,'.build/test/index.mjs'),tsconfig:resolve(service,'tsconfig.json'),metafile:true});
console.log(JSON.stringify({build:'pass',mode:'offline bundle only',environment:'test',binding:report.binding,
  targetValidation:report.idFormatValid?'format valid; remote ownership not queried':'blocked: invalid owner-provided UUID',
  deployment:'not run',migration:'not run',remoteWrite:'not run'}));
