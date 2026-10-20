// One public official request, no retries, no database writes, no fixture substitution.
import {spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
const date=process.argv[2]||'2026-10-14';
mkdirSync('.local',{recursive:true,mode:0o700});
await build({entryPoints:['src/twse.ts'],bundle:true,platform:'node',format:'esm',outfile:'.local/twse.mjs',tsconfig:'tsconfig.json'});
const {checkDate,twseUrl,extractDay,validateRows}=await import(pathToFileURL(resolve('.local/twse.mjs')));
checkDate(date);
const fetched=spawnSync('curl',['--silent','--show-error','--proto','=https','--max-redirs','0','--max-time','15','--max-filesize','2000000','--output','.local/official.json','--write-out','%{http_code}\t%{content_type}',twseUrl(date)],{encoding:'utf8',timeout:18000});
const [httpStatus,contentType]=String(fetched.stdout).split('\t');
let report={source:twseUrl(date),requestedDate:date,httpStatus:Number(httpStatus)||null,contentType,status:'blocked',databaseWrites:0,fixture:false};
try {
  if(fetched.status!==0) throw Error(fetched.error?.code||`FETCH_EXIT_${fetched.status}`);
  if(httpStatus!=='200'||!/application\/json/i.test(contentType||'')) throw Error('HTTP_OR_CONTENT_TYPE_INVALID');
  const payload=JSON.parse(readFileSync('.local/official.json','utf8')),table=extractDay(payload,date);
  let count=0,excluded=0,filtered=0;const symbols=new Set();
  for(let offset=0;offset<table.data.length;offset+=25){
    const result=validateRows(table.fields,table.data.slice(offset,offset+25),date);
    for(const row of result.rows){if(symbols.has(row.symbol))throw Error('DUPLICATE_SYMBOL');symbols.add(row.symbol);}
    count+=result.rows.length;excluded+=result.excluded;filtered+=result.filtered;
  }
  if(!count||count+excluded+filtered!==table.data.length) throw Error('ROW_COUNT_INVALID');
  report={...report,status:'pass',effectiveDate:date,rawCount:table.data.length,validOHLCVCount:count,excludedOHLCUnavailable:excluded,filteredUnsupportedSymbol:filtered,completeness:'partial',missing:['dated trusted previous reference'],marketComplete:false};
} catch(error){report={...report,error:error.message};}
writeFileSync('.local/official-report.json',JSON.stringify(report,null,2),{mode:0o600});
console.log(JSON.stringify(report,null,2));
if(report.status!=='pass')process.exitCode=2;
