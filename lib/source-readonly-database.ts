import {updateDatabase} from './source-update-context';
/** Diagnostic-build capability: no raw binding, mutation method or arbitrary SQL escapes. */
const allowed = new Set([
  ...['data_snapshots','data_snapshot_chunks','market_snapshot_jobs','trusted_market_snapshot_records'].map(table=>'SELECT COUNT(*) AS count FROM '+table),
  "SELECT key,data_date,updated_at,length(CAST(payload AS BLOB)) AS stored_bytes,CASE WHEN substr(payload,1,8)='@chunks:' THEN substr(payload,1,512) ELSE NULL END AS chunk_pointer FROM data_snapshots WHERE key>=? AND key<? ORDER BY data_date DESC LIMIT 1",
  'SELECT payload,data_date,updated_at FROM data_snapshots WHERE key=?',
  'SELECT payload FROM data_snapshot_chunks WHERE key=? ORDER BY chunk_index',
  'SELECT key FROM data_snapshots WHERE key >= ? AND key < ? ORDER BY key LIMIT ?',
  'SELECT payload FROM market_snapshot_jobs WHERE id=?',
]);
const denied=()=>{throw Error('SOURCE_DIAGNOSTIC_WRITE_BLOCKED');};
export function sourceReadonlyDatabase(binding: any): any {
  if(!binding)return undefined;
  const updater=updateDatabase();if(updater)return updater;
  return Object.freeze({
    prepare(sql:string){
      if(typeof sql!=='string'||!allowed.has(sql))return denied();
      const wrap=(statement:any):any=>Object.freeze({
        bind(...values:unknown[]){return wrap(statement.bind(...values));},
        first(...args:unknown[]){return statement.first(...args);},
        all(...args:unknown[]){return statement.all(...args);},
        run:denied,raw:denied,
      });
      return wrap(binding.prepare(sql));
    },
    batch:denied,exec:denied,dump:denied,withSession:denied,
  });
}
