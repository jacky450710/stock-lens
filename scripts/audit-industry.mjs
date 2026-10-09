import {loadTS} from '../tests/load-ts.mjs';
import {writeFileSync,mkdirSync} from 'node:fs';
const {industryAudit}=await loadTS('lib/industry-audit.ts');
const result=industryAudit();
if(process.argv[2]){mkdirSync(new URL('.', 'file://'+process.argv[2]),{recursive:true});writeFileSync(process.argv[2],JSON.stringify(result,null,2)+'\n');}
console.log(JSON.stringify(result,null,2));
if(result.classificationConflicts||result.heatmapDoubleCountErrorCount||result.sharedFilterMismatchCount)process.exitCode=1;
