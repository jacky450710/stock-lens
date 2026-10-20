import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';

// Local process only. No connection string, D1 UUID or remote transport accepted.
export function localDatabase(path,{initialize=false}={}) {
  const sqlite=new DatabaseSync(path);
  sqlite.exec('PRAGMA foreign_keys=ON');
  if(initialize) for(const file of readdirSync('migrations').filter(x=>/^\d+.*\.sql$/.test(x)).sort()) sqlite.exec(readFileSync('migrations/'+file,'utf8'));
  const prepare=sql=>{
    let args=[];
    const statement={bind(...values){args=values;return statement;},
      async all(){return {success:true,results:sqlite.prepare(sql).all(...args).map(x=>({...x})),meta:{changes:sqlite.prepare('SELECT changes() n').get().n}};},
      async first(column){const row=(await statement.all()).results[0];return column?row?.[column]??null:row??null;},
      async run(){const r=sqlite.prepare(sql).run(...args);return {success:true,results:[],meta:{changes:Number(r.changes)}};}};
    return statement;
  };
  const db={prepare,async batch(statements){sqlite.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
  return {sqlite,db};
}
