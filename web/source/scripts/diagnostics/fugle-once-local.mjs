// Safe default command. No transport, environment access, credentials or network.
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
try {
  const {outputFiles} = await build({entryPoints:[fileURLToPath(new URL('./fugle-once.ts', import.meta.url))],
    bundle:true, platform:'node', format:'esm', write:false});
  const {createFugleOnceDiagnostic} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
  console.log(JSON.stringify(await createFugleOnceDiagnostic()()));
} catch {
  console.log(JSON.stringify({httpStatus:null, errorCode:'LOCAL_TOOL_LOAD_FAILED'}));
  process.exitCode = 1;
}
