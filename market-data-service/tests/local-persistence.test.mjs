import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {localDatabase} from '../scripts/local-sqlite.mjs';

test('local durable adapter reopens committed state and rolls back a partial batch',async()=>{
  const directory=mkdtempSync('.local/persist-test-'),path=directory+'/market.sqlite';
  let connection=localDatabase(path,{initialize:true});
  try {
    await connection.db.prepare('INSERT INTO access_windows(role,window,hits) VALUES(?,?,?)').bind('reader',1,1).run();
    await assert.rejects(connection.db.batch([
      connection.db.prepare('UPDATE access_windows SET hits=2 WHERE role=?').bind('reader'),
      connection.db.prepare('INSERT INTO access_windows(role,window,hits) VALUES(?,?,?)').bind('reader',1,3),
    ]));
    connection.sqlite.close();connection=localDatabase(path);
    assert.equal((await connection.db.prepare('SELECT hits FROM access_windows WHERE role=?').bind('reader').first()).hits,1);
  }finally{connection.sqlite.close();rmSync(directory,{recursive:true});}
});
test('local runner rejects remote/deploy/restore flags before opening storage or using network',()=>{
  for(const flag of ['--remote','--deploy','--restore']){
    const result=spawnSync(process.execPath,['scripts/run-official-local.mjs','2026-10-20',flag],{encoding:'utf8'});
    assert.notEqual(result.status,0);assert.match(result.stderr,/Use: DATE/);
  }
});
