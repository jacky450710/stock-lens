import {DatabaseSync} from 'node:sqlite';
import {build} from 'esbuild';
import {mkdirSync,readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
mkdirSync('.local',{recursive:true,mode:0o700});
export async function load(name) {
  const output=resolve(`.local/test-${name}.mjs`);
  await build({entryPoints:[`src/${name}.ts`],bundle:true,format:'esm',platform:'node',outfile:output,tsconfig:'tsconfig.json'});
  return import(pathToFileURL(output));
}
export function sqliteD1() {
  const sqlite=new DatabaseSync(':memory:');
  for(const name of readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort()) sqlite.exec(readFileSync('migrations/'+name,'utf8'));
  const prepare=sql=>{
    let values=[];
    const statement={
      sql, // Test-only introspection for deterministic interleavings; not HTTP input.
      bind(...args){values=args;return statement;},
      async all(){const result=sqlite.prepare(sql).all(...values).map(r=>({...r}));return {success:true,results:result,meta:{changes:sqlite.prepare('SELECT changes() n').get().n,duration:0}};},
      async first(column){const row=(await statement.all()).results[0];return column?row?.[column]??null:row??null;},
      async run(){const result=sqlite.prepare(sql).run(...values);return {success:true,results:[],meta:{changes:Number(result.changes),duration:0}};},
    };return statement;
  };
  const db={prepare,async batch(statements){sqlite.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sqlite.exec('COMMIT');return results;}catch(error){sqlite.exec('ROLLBACK');throw error;}}};
  return {sqlite,db,env:{MARKET_DB:db,SERVICE_ENABLED:'1',ALLOW_FIXTURES:'1',ALLOW_OFFICIAL_FETCH:'0',ADMIN_KEY:'local-admin-key-for-test-only-32-bytes',READER_KEY:'local-reader-key-for-test-only-32-bytes'}};
}
