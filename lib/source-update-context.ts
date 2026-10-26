import {AsyncLocalStorage} from 'node:async_hooks';
export type UpdateScope={db:any;dataset:string;date:string;jobId:string;token?:string;until?:number;started:number;sql:number;sqlMs:number;writes:number;returnedRows?:number;maxRowsReturned?:number};
const storage=new AsyncLocalStorage<UpdateScope>();
export const updateScope=()=>storage.getStore();
export const withUpdateScope=<T>(scope:UpdateScope,fn:()=>Promise<T>)=>storage.run(scope,fn);
const tables=new Set(['data_snapshots','data_snapshot_chunks','market_snapshot_jobs','institutional_daily_history']);
const deny=():never=>{throw Error('SOURCE_UPDATER_CAPABILITY_DENIED');};
/** Request-local capability. Ordinary Reader tasks never receive it. */
export function updateDatabase(){
 const scope=updateScope();if(!scope)return null;
 const keyAllowed=(v:unknown)=>typeof v==='string'&&(
  v===scope.jobId||(scope.dataset.endsWith(':TWSE')&&v===`native-publication:${scope.dataset}`)||v===`official-price-day:${scope.dataset.split(':')[1]}:${scope.date}`||v.startsWith(`official-price-day:${scope.dataset.split(':')[1]}:${scope.date}:`)||
  v===`institutional-history:market:${scope.dataset.split(':')[1]}:${scope.date}`||v.startsWith(`institutional-history:market:${scope.dataset.split(':')[1]}:${scope.date}:`)||
  scope.dataset.startsWith('institutional:')&&(v==='institutional-history:official-v1'||v.startsWith('institutional-history:official-v1:'))||
  v===`official-trading-calendar:TWSE:${scope.date.slice(0,4)}`||v.startsWith(`official-trading-calendar:TWSE:${scope.date.slice(0,4)}:`)||v.startsWith('premium-input:'+scope.jobId+':')||(v===`verified-market-closure:${scope.dataset.split(':')[1]}:${scope.date}`||scope.dataset.endsWith(':TWSE')&&v.startsWith(`verified-market-closure:${scope.dataset.split(':')[1]}:${scope.date}:`))||
  v===`validation-failure:${scope.dataset.startsWith('price:')?'rawPrice':'institutional'}:market`||v===`publication-failure:official-price-day:${scope.dataset.split(':')[1]}:${scope.date}`);
 const budget=(n=1)=>{if(performance.now()-scope.started>12000)throw Error('SOURCE_UPDATER_STEP_DEADLINE');scope.sql+=n;if(scope.sql>48)throw Error('SOURCE_UPDATER_SQL_BUDGET');};
 const observe=(rows:any[])=>{scope.returnedRows=(scope.returnedRows||0)+rows.length;scope.maxRowsReturned=Math.max(scope.maxRowsReturned||0,rows.length);if(rows.length>128)throw Error('SOURCE_UPDATER_QUERY_ROW_BUDGET');};
 const guard=()=>scope.db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM market_snapshot_jobs WHERE id=? AND json_extract(payload,'$.leaseToken')=? AND lease_until>CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)) THEN 1 ELSE json('SOURCE_UPDATER_LEASE_LOST') END AS valid").bind(scope.jobId,scope.token);
 const plans=new WeakMap<object,{sql:string;args:()=>any[];validate:()=>void;mutating:boolean;claim:boolean;checkpoint:boolean}>();
 const prepare=(sql:string)=>{
  if(typeof sql!=='string'||/[;]|--|\/\*/.test(sql))return deny();
  const refs=[...sql.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE(?!\s+SET\b))\s+([a-z_]+)/gi)].map(m=>m[1]);if(!refs.length||refs.some(t=>!tables.has(t)))return deny();
  const mutating=!/^SELECT\b/.test(sql),claim=/^INSERT INTO market_snapshot_jobs .*RETURNING payload$/.test(sql),checkpoint=/^UPDATE market_snapshot_jobs SET (?:lease_until=0,payload|payload)=/.test(sql);
  if(mutating&&!/^(INSERT INTO|UPDATE|DELETE FROM) /.test(sql))return deny();
  let args:any[]=[];
  const validate=()=>{
   if(!mutating)return;
   if(claim){if(args[0]!==scope.jobId||typeof args[1]!=='number'||args[1]<=Date.now()||args[1]>Date.now()+100000)return deny();return;}
   if(!scope.token)return deny();
   if(checkpoint){if(!args.includes(scope.jobId)||!args.includes(scope.token))return deny();return;}
   if(/^INSERT INTO institutional_daily_history/.test(sql)){if(!scope.dataset.startsWith('institutional:')||args[1]!==scope.dataset.split(':')[1]||args[2]!==scope.date)return deny();return;}
   if(!keyAllowed(args[0])||args[0]===`native-publication:${scope.dataset}`&&args[2]!==scope.date)return deny();
  };
  const statement:any={bind(...values:any[]){args=values;validate();return statement;},async first(){validate();budget(mutating&&!claim?2:1);const start=performance.now();try{
   if(mutating&&!claim){const result=await scope.db.batch([guard(),scope.db.prepare(sql).bind(...args)]);return result[1]?.results?.[0]||null;}
   const row=await scope.db.prepare(sql).bind(...args).first();observe(row?[row]:[]);if(claim&&row){const data=JSON.parse(row.payload);scope.token=data.leaseToken;scope.until=args[1];scope.writes++;}return row;
  }finally{scope.sqlMs+=performance.now()-start;}},async all(){if(mutating)return deny();budget();const start=performance.now();try{const result=await scope.db.prepare(sql).bind(...args).all();observe(result.results||[]);return result;}finally{scope.sqlMs+=performance.now()-start;}},async run(){if(!mutating||claim)return deny();validate();budget(mutating&&!claim?2:1);const start=performance.now();try{
   const result=await scope.db.batch([guard(),scope.db.prepare(sql).bind(...args)]),r=result[1];scope.writes+=Number(r.meta?.changes||0);
   if(checkpoint&&r.meta?.changes!==1)throw Error('SOURCE_UPDATER_LEASE_LOST');return r;
  }catch(e){if(e instanceof Error&&/malformed JSON/i.test(e.message))throw Error('SOURCE_UPDATER_LEASE_LOST');throw e;}finally{scope.sqlMs+=performance.now()-start;}},raw:deny};plans.set(statement,{sql,args:()=>args,validate,mutating,claim,checkpoint});return statement;
 };
 return Object.freeze({prepare,async batch(statements:any[]){
  if(!scope.token||statements.length<1||statements.length>25)return deny();
  const batch=statements.map(s=>{const p=plans.get(s);if(!p||!p.mutating||p.claim||p.checkpoint)return deny();p.validate();return scope.db.prepare(p.sql).bind(...p.args());});
  budget(batch.length+1);const start=performance.now();try{const result=(await scope.db.batch([guard(),...batch])).slice(1);for(const r of result)scope.writes+=Number(r.meta?.changes||0);return result;}catch(e){if(e instanceof Error&&/malformed JSON/i.test(e.message))throw Error('SOURCE_UPDATER_LEASE_LOST');throw e;}finally{scope.sqlMs+=performance.now()-start;}
 },exec:deny,dump:deny,withSession:deny});
}
