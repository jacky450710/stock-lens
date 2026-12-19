import catalog from './data/stocks.json';
import companySource from './data/company-classification-source.json';
import {classifyStock,CLASSIFICATION_VERSION,normalizeId} from './market-themes';
import {TAXONOMY_VERSION} from './industry-classification';
const names=new Map(catalog.stocks.map(s=>[s.id,s.name]));
const symbols=new Set([...names.keys(),...Object.keys(companySource.companies)]);
export const classificationSnapshot={classificationVersion:CLASSIFICATION_VERSION,taxonomyVersion:TAXONOMY_VERSION,sourceVersion:companySource.sourceVersion,generatedAt:companySource.generatedAt,bySymbol:Object.fromEntries([...symbols].map(symbol=>[symbol,{symbol,name:names.get(symbol)||(companySource.companies as any)[symbol]?.name||symbol,...classifyStock(symbol,null)}]))};
export function classificationFor(symbol:unknown,company?:any){const id=normalizeId(symbol);return company?{symbol:id,name:names.get(id)||id,...classifyStock(id,company)}:classificationSnapshot.bySymbol[id]||{symbol:id,name:id,...classifyStock(id,null)}}
export function reclassifyRows(rows:any[]){return (Array.isArray(rows)?rows:[]).filter(row=>row?.id!=null).map(row=>{const c=classificationFor(row.id),fine=c.subSector!=='待分類'&&c.classificationConfidence!=='Low';return {...row,...c,id:String(row.id),name:row.name||c.name,majorIndustry:c.primarySector,fundTheme:c.theme,segment:c.subSector,industry:fine?`${c.theme}／${c.subSector}`:'其他／待分類'}})}
