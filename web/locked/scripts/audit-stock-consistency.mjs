import {readFileSync,writeFileSync} from 'node:fs';
import {loadTS} from '../tests/load-ts.mjs';
const args=process.argv.slice(2),option=k=>args[args.indexOf(k)+1],input=args.includes('--input')?option('--input'):null,base=args.includes('--base-url')?option('--base-url'):null;
let report;
if(base){const response=await fetch(new URL('/api/consistency-audit',base),{headers:process.env.STOCK_LENS_AUDIT_COOKIE?{Cookie:process.env.STOCK_LENS_AUDIT_COOKIE}:{}});if(!response.ok)throw Error('AUDIT_READ_FAILED:'+response.status);report=await response.json();if(report.status!=='complete')throw Error('PRODUCTION_AUDIT_NOT_COMPLETE');}
else if(input){const corpus=JSON.parse(readFileSync(input,'utf8'));const {summarizeConsistency}=await loadTS('lib/stock-consistency.ts');report={...summarizeConsistency(corpus.stocks,corpus.universeCount),provenance:corpus.provenance||'unspecified'};}
else throw Error('Use --base-url for deployed read-only D1 audit, or --input for a verified snapshot export; no synthetic market data are generated.');
console.log(JSON.stringify(report,null,2));if(args.includes('--output'))writeFileSync(option('--output'),JSON.stringify(report,null,2));if(report.mismatchCountAfter||report.scannedCount!==report.universeCount)process.exitCode=1;
