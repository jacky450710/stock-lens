import type {StockClassification} from './market-themes';
export const PEER_PE_CONFIG={minimumSamples:5,maximumPe:200,maximumAgeDays:45,outlierIqrMultiplier:1.5} as const;
export type PeerPeSample={symbol:string;pe:number|null;eps?:number|null;classification:StockClassification;dataDate:string;source:string;validated:boolean;publicationFailed?:boolean};
const groups:Record<string,string>={'先進製程晶圓代工':'晶圓代工','成熟製程晶圓代工':'晶圓代工','PCB':'印刷電路板','高速PCB':'印刷電路板','PCB與軟板':'印刷電路板'};
export function peerIndustryGroup(c:StockClassification){
 if(c.classificationStatus==='verified'&&c.primaryIndustry){
  if(['晶圓代工','PCB','CCL'].includes(c.primaryIndustry))return {key:c.primaryIndustry,label:c.primaryIndustry,scope:'primaryIndustry'};
  return {key:c.primaryIndustry+':'+(c.subIndustry||c.primaryIndustry),label:c.subIndustry&&c.subIndustry!==c.primaryIndustry?c.primaryIndustry+'／'+c.subIndustry:c.primaryIndustry,scope:'subIndustry'};
 }
 return null;
}
export function comparablePeers(a:StockClassification,b:StockClassification){
 if(a.classificationVersion||b.classificationVersion){const x=peerIndustryGroup(a),y=peerIndustryGroup(b);return !!x&&!!y&&x.key===y.key;}
 if(a.classificationConfidence==='Low'||b.classificationConfidence==='Low'||a.primarySector!==b.primarySector||a.primarySector==='其他／待分類')return false;
 if(a.subSector!=='待分類'&&b.subSector!=='待分類')return (groups[a.subSector]||a.subSector)===(groups[b.subSector]||b.subSector);
 // Broad official industry groups are comparable only to the same official broad industry.
 return a.subSector==='待分類'&&b.subSector==='待分類'&&a.classificationSource.startsWith('officialIndustry:')&&b.classificationSource.startsWith('officialIndustry:');
}
export function percentile(values:number[],p:number){const n=(values.length-1)*p,lo=Math.floor(n),hi=Math.ceil(n);return values[lo]+(values[hi]-values[lo])*(n-lo);}
export function calculatePeerPe(symbol:string,classification:StockClassification,samples:PeerPeSample[],asOf:string){
 const unique=new Map<string,PeerPeSample>();
 for(const s of samples){const age=(Date.parse(asOf)-Date.parse(s.dataDate))/86400000;
  if(s.symbol===symbol||!s.validated||s.publicationFailed||!comparablePeers(classification,s.classification)||typeof s.pe!=='number'||!Number.isFinite(s.pe)||s.pe<=0||s.pe>PEER_PE_CONFIG.maximumPe||s.eps!=null&&(!Number.isFinite(s.eps)||s.eps<=0)||!s.source||!/^\d{4}-\d{2}-\d{2}$/.test(s.dataDate)||!Number.isFinite(age)||age<0||age>PEER_PE_CONFIG.maximumAgeDays)continue;
  if(!unique.has(s.symbol)||s.dataDate>unique.get(s.symbol)!.dataDate)unique.set(s.symbol,s);
 }
 const candidates=[...unique.values()].sort((a,b)=>a.pe!-b.pe!),values=candidates.map(s=>s.pe!);
 const q1=values.length?percentile(values,.25):null,q3=values.length?percentile(values,.75):null,iqr=q1!==null&&q3!==null?q3-q1:0;
 const accepted=candidates.filter(s=>values.length<PEER_PE_CONFIG.minimumSamples||s.pe!>=q1!-iqr*PEER_PE_CONFIG.outlierIqrMultiplier&&s.pe!<=q3!+iqr*PEER_PE_CONFIG.outlierIqrMultiplier),kept=accepted.map(s=>s.pe!),enough=kept.length>=PEER_PE_CONFIG.minimumSamples;
 const group=peerIndustryGroup(classification);
 return {status:enough?'complete':'insufficient',comparisonGroup:group?.label||classification.subSector,comparisonScope:group?.scope||'legacy',taxonomyVersion:classification.classificationVersion||null,fallbackUsed:group?.scope==='primaryIndustry',primarySector:classification.primarySector,subSector:classification.subSector,sampleCount:kept.length,excludedCount:samples.length-accepted.length,median:enough?percentile(kept,.5):null,q1:enough?percentile(kept,.25):null,q3:enough?percentile(kept,.75):null,dataDate:accepted.map(s=>s.dataDate).sort()[0]||null,latestDataDate:accepted.map(s=>s.dataDate).sort().at(-1)||null,stale:accepted.some(s=>s.dataDate<asOf),peers:accepted.map(s=>({symbol:s.symbol,pe:s.pe,dataDate:s.dataDate,source:s.source})),method:'verified comparable core business; positive validated PE; EPS nonpositive excluded; Tukey 1.5 IQR; linear-interpolated Q1/median/Q3'};
}
