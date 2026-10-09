import catalog from './data/stocks.json';
import {classificationFor,reclassifyRows} from './classification-snapshot';
import {INDUSTRY_FILTERS,matchesIndustry,uniqueIndustryRows,TAXONOMY_VERSION} from './industry-classification';
import {comparablePeers,peerIndustryGroup} from './peer-pe';
import {heatmapLayout} from './heatmap-layout';
const controls=['2330','2313','6139','8021','6805','3017','3324','2421','3338','3653','1303','6446'];
/** Audits the supported universe, never treats pending guesses as verified coverage. */
export function industryAudit(){
 const rows=catalog.stocks.map(s=>({...classificationFor(s.id),market:s.market})),eligible=rows.filter(r=>/^\d{4}$/.test(r.symbol)&&!r.symbol.startsWith('0'));
 const conflicts:{symbol:string;reason:string}[]=[],hasClaim=(r:any,claim:string)=>r.sourceReferences?.some((s:any)=>/^https:\/\//.test(s.url)&&s.claims.includes(claim));
 for(const r of rows){
  if(r.classificationStatus==='verified'&&(!r.primaryIndustry||!hasClaim(r,'primaryIndustry')))conflicts.push({symbol:r.symbol,reason:'unverified primary'});
  for(const theme of r.themes||[])if(!hasClaim(r,'theme:'+theme))conflicts.push({symbol:r.symbol,reason:'unverified theme '+theme});
  for(const secondary of r.secondaryIndustries||[])if(!hasClaim(r,'secondary:'+secondary)||secondary===r.primaryIndustry)conflicts.push({symbol:r.symbol,reason:'invalid secondary '+secondary});
  if(r.businessDescription&&r.industryInformationStatus==='unavailable')conflicts.push({symbol:r.symbol,reason:'business present but information unavailable'});
  if(r.officialSector&&(!r.officialSectorCode||!hasClaim(r,'officialSector')))conflicts.push({symbol:r.symbol,reason:'unverified official industry'});
 }
 const marketRows=rows.map((r,i)=>({...r,id:r.symbol,turnoverValue:i+1})),duplicated=[...marketRows,...marketRows.filter(r=>(r.themes?.length||0)>1)],unique=uniqueIndustryRows(duplicated,r=>r.id);
 const layout=heatmapLayout(duplicated.map(r=>({...r,name:r.companyName,changePercent:0})),390,620,true,false);
 const doubleCount=layout.includedCount!==unique.length||layout.marketTotal!==marketRows.reduce((n,r)=>n+r.turnoverValue,0)?1:0;
 const taxonomyMismatch=INDUSTRY_FILTERS.reduce((sum,f)=>sum+rows.filter(r=>matchesIndustry(r,f.id)!==matchesIndustry(reclassifyRows([{id:r.symbol}])[0],f.id)).length,0);
 const covered=(predicate:(r:any)=>boolean)=>{const n=eligible.filter(predicate).length;return {count:n,total:eligible.length,percent:Math.round(n/eligible.length*10000)/100}};
 return {taxonomyVersion:TAXONOMY_VERSION,universeCount:rows.length,scannedCount:rows.length,companyCount:eligible.length,otherSecurityCount:rows.length-eligible.length,officialL1Coverage:covered(r=>r.officialSectorStatus==='verified'),verifiedL2Coverage:covered(r=>r.classificationStatus==='verified'),l3EvidenceCoverage:covered(r=>r.themes.length>0&&r.themes.every((t:string)=>hasClaim(r,'theme:'+t))),themeClaimCount:rows.reduce((n,r)=>n+(r.themes?.length||0),0),themeEvidenceMissingCount:conflicts.filter(c=>c.reason.startsWith('unverified theme')).length,unknownL2Count:eligible.filter(r=>r.classificationStatus!=='verified').length,officialOtherCount:eligible.filter(r=>r.officialSectorCode==='20').length,officialMissingByMarket:Object.fromEntries(['上市','上櫃'].map(m=>[m,eligible.filter(r=>r.market===m&&r.officialSectorStatus!=='verified').length])),classificationConflicts:conflicts.length,conflicts:conflicts.slice(0,20),heatmapDoubleCountErrorCount:doubleCount,doubleCountCheckBasis:'Real heatmap mapper with a duplicated-universe structural fixture; not a live market financial audit',sharedFilterMismatchCount:taxonomyMismatch,thermalFinds6805:matchesIndustry(classificationFor('6805'),'fine:散熱／熱管理'),hingeExcludedFromPureThermalPeers:!comparablePeers(classificationFor('6805'),classificationFor('3017')),sampleCorrections:controls.map(symbol=>{const c=classificationFor(symbol);return {symbol,name:c.companyName,officialSector:c.officialSector,primaryIndustry:c.primaryIndustry,secondaryIndustries:c.secondaryIndustries,themes:c.themes,confidence:c.confidence,comparisonGroup:peerIndustryGroup(c)}}),blockers:['Official source cache has no verified TPEx sector code for many companies; these remain unavailable rather than inferred.','Unlinked historical fine classifications remain pending until a verifiable business source is added.','Industry strength requires validated sector flow/relative-strength evidence; company introduction alone never earns a positive score.']};
}
