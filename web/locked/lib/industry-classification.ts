import {FUND_SECTORS,fundSectorDefinition} from './fund-sector-registry';
import catalog from './data/stocks.json';
import companies from './data/company-classification-source.json';
import evidence from './data/industry-evidence-v23.json';

export const TAXONOMY_VERSION='premium-v2.3-industry-3';
export type IndustryReference={url:string;title:string;kind:string;claims:string[];verifiedAt:string};
export type IndustryClassification={symbol:string;companyName:string;officialSector:string|null;officialSectorCode:string|null;primaryIndustry:string|null;secondaryIndustries:string[];subIndustry:string|null;themes:string[];products:string[];businessDescription:string|null;sourceReferences:IndustryReference[];confidence:'High'|'Medium'|'Low';verifiedAt:string|null;classificationVersion:string;classificationStatus:'verified'|'pending';officialSectorStatus:'verified'|'unavailable';industryInformationStatus:'complete'|'partial'|'unavailable';industryStrengthStatus:'unavailable'};
export const OFFICIAL_INDUSTRIES:Record<string,string>={'01':'水泥工業','02':'食品工業','03':'塑膠工業','04':'紡織纖維','05':'電機機械','06':'電器電纜','08':'玻璃陶瓷','09':'造紙工業','10':'鋼鐵工業','11':'橡膠工業','12':'汽車工業','14':'建材營造','15':'航運業','16':'觀光餐旅','17':'金融保險','18':'貿易百貨','20':'其他','21':'化學工業','22':'生技醫療業','23':'油電燃氣業','24':'半導體業','25':'電腦及週邊設備業','26':'光電業','27':'通信網路業','28':'電子零組件業','29':'電子通路業','30':'資訊服務業','31':'其他電子業','32':'文化創意業','33':'農業科技業','34':'電子商務','35':'綠能環保','36':'數位雲端','37':'運動休閒','38':'居家生活'};
export const INDUSTRY_TAXONOMY={
 semiconductor:['晶圓代工','IC 設計','ASIC','先進封裝','封裝測試','半導體設備','半導體材料','記憶體','測試介面'],
 server:['伺服器 ODM','散熱／熱管理','精密樞紐／轉軸','液冷散熱零組件','電源供應','BBU 備援電池','高速連接器','機殼／機構件','網路交換器'],
 pcb:['PCB','HDI','IC 載板','ABF 載板','CCL','鑽針與加工','PCB 設備','PCB 材料'],
 optical:['光收發模組','光通訊零組件','矽光子','CPO','網通設備','高速傳輸'],
 engineering:['無塵室工程','機電工程','重電設備','電力基礎設施'],
 components:['被動元件'],
 thermal:['氣冷散熱','液冷散熱','水冷快接頭 QD','冷板 Cold Plate','均熱板 Vapor Chamber','熱管 Heat Pipe','散熱風扇','熱管理零組件','資料中心散熱'],
 themes:['AI 伺服器','AI 液冷','CoWoS','先進封裝','矽光子','CPO','低軌衛星','機器人','車用電子','資料中心','高速傳輸','先進製程','摺疊裝置','水冷快接頭'],
};
const unique=(v:string[])=>[...new Set(v.filter(Boolean))];
const names=new Map(catalog.stocks.map(s=>[s.id,s.name]));
const normalizePrimary=(legacy:any)=>{
 const sub=legacy?.subSector||'',theme=legacy?.theme||'';
 if(/晶圓代工/.test(sub))return '晶圓代工';if(/CCL/.test(sub))return 'CCL';if(/鑽針|銑刀/.test(sub))return '鑽針與加工';if(/廠務|無塵室/.test(sub))return '無塵室工程';
 if(/散熱|液冷|熱交換/.test(sub))return '散熱／熱管理';if(/IC載板/.test(sub))return /ABF/.test(sub)?'ABF 載板':'IC 載板';if(/PCB|軟板/.test(sub))return 'PCB';
 if(/Server/.test(sub))return (legacy.tags||[]).includes('ODM')?'伺服器 ODM':null;if(/電源/.test(sub))return '電源供應';if(/交換器/.test(sub))return '網路交換器';if(/機殼/.test(sub))return '機殼／機構件';
 if(/ASIC/.test(sub))return 'ASIC';if(/光收發/.test(sub))return '光收發模組';if(/光通訊/.test(theme))return '光通訊零組件';if(/IC設計|IC 設計/.test(theme))return /ASIC/.test(sub)?'ASIC':'IC 設計';
 return /待分類/.test(sub)?null:/半導體設備|半導體材料|記憶體|先進封裝/.test(theme)?theme:sub;
};
const businessRules:[string,RegExp][]=[['晶圓代工',/晶圓代工/],['IC 設計',/積體電路設計|IC\s*設計/],['CCL',/銅箔基板|銅箔積層板/],['PCB',/印刷電路板/],['散熱／熱管理',/散熱模組|散熱風扇/],['精密樞紐／轉軸',/轉軸|樞紐/],['無塵室工程',/無塵室.*(?:工程|建造)|無塵室及相關/],['電源供應',/電源供應/],['半導體設備',/半導體.*(?:設備|清洗|蝕刻)/],['生技新藥',/新藥.*(?:研發|研究|開發)/],['被動元件',/被動元件|積層陶瓷電容|晶片電阻/],['網通設備',/網路通訊設備|網路通信設備|無線網路設備|網通設備/],['記憶體',/記憶體模組|快閃記憶體|動態隨機存取記憶體/],['光通訊零組件',/光(?:纖通訊|通訊|通信)(?:元件|模組|收發器|零組件)/],['伺服器 ODM',/伺服器.{0,30}(?:ODM|代工)|ODM.{0,30}伺服器/i]];
const themeAlias:Record<string,string>={'AI Server':'AI 伺服器','GPU Server':'AI 伺服器','車用PCB':'車用電子','高速PCB':'高速傳輸'};
/** Additive resolver: official identity is never inferred from a name or a theme. */
export function industryClassificationEngine(symbol:string,company:any=null,legacy:any=null):IndustryClassification{
 const seed=(companies.companies as Record<string,any>)[symbol],entry=(evidence.companies as Record<string,any>)[symbol];
 const identity=company?.symbol??company?.['公司代號']??company?.SecuritiesCompanyCode;
 if(identity!=null&&String(identity)!==symbol)company=null;
 if(company?.validation?.valid===false||company?.validation?.publicationFailed)company=null;
 const suppliedSource=company?.sourceUrl||company?.source||'';
 const officialProfile=identity!=null&&/^https:\/\/(?:openapi\.twse\.com\.tw|(?:www\.)?(?:twse\.com\.tw|tpex\.org\.tw|mops(?:ov|fin)?\.twse\.com\.tw))\//.test(suppliedSource);
 const trustedProfile=identity!=null&&(officialProfile||company?.validation?.valid===true);
 const suppliedCode=officialProfile?(company?.officialSectorCode??company?.IndustryCode??company?.['產業別']):null;
 const code=String(suppliedCode??seed?.IndustryCode??entry?.officialSectorCode??'').padStart(2,'0');
 const official=OFFICIAL_INDUSTRIES[code]||null;
 const refs:IndustryReference[]=[];
 if(official)refs.push({url:officialProfile?(company?.sourceUrl||company?.source||''):seed?.sourceUrl||entry?.officialSource||company?.sourceUrl||company?.source||'',title:'官方產業分類 #'+code,kind:'official',claims:['officialSector'],verifiedAt:officialProfile?(company?.dataDate||''):seed?.lastVerified||entry?.verifiedAt||company?.dataDate||''});
 let primary:string|null=null,secondary:string[]=[],sub:string|null=null,themes:string[]=[],products:string[]=[],business:string|null=null;
 if(entry){primary=entry.primaryIndustry;secondary=entry.secondaryIndustries||[];sub=entry.subIndustry||primary;themes=entry.themes||[];products=entry.products||[];business=entry.businessDescription||null;refs.push(...entry.sourceReferences.map((r:any)=>({...r,verifiedAt:entry.verifiedAt})));}
 else if(legacy?.classificationConfidence==='High'&&legacy?.sourceUrl){primary=normalizePrimary(legacy);sub=primary?legacy.subSector:null;themes=unique((legacy.tags||[]).map((t:string)=>themeAlias[t]||t).filter((t:string)=>INDUSTRY_TAXONOMY.themes.includes(t)));refs.push({url:legacy.sourceUrl,title:'既有已覆核公司業務分類',kind:'reviewed-company',claims:['primaryIndustry','subIndustry',...themes.map(t=>'theme:'+t)],verifiedAt:legacy.lastVerified});}
 const providedSource=company?.sourceUrl||company?.source;
 const profileBusiness=company?.mainBusiness||company?.BusinessScope||company?.['主要經營業務'];
 // Only actual, identified, sourced descriptions; ambiguous multi-business text cannot choose a primary.
 if(typeof profileBusiness==='string'&&providedSource&&trustedProfile){const disclosed=profileBusiness.trim();if(disclosed){business=officialProfile?disclosed:business||disclosed;const ref:IndustryReference={url:providedSource,title:'已解析公司公開業務資料',kind:'company-profile',claims:['businessDescription'],verifiedAt:company.updatedAt?.slice?.(0,10)||company.dataDate||''};refs.push(ref);const hits=businessRules.filter(([,p])=>p.test(disclosed));if(!primary&&hits.length===1){primary=hits[0][0];sub=primary;ref.claims.push('primaryIndustry');}for(const [name] of hits)if(name!==primary){secondary.push(name);ref.claims.push('secondary:'+name);}for(const [name,pattern] of [['AI 伺服器',/(?:AI\s*伺服器|人工智慧伺服器|AI\s*SERVER)/i],['矽光子',/矽光子|silicon photonics/i],['CPO',/共封裝光學|\bCPO\b/]] as const)if(pattern.test(disclosed)){themes.push(name);ref.claims.push('theme:'+name);}}}
 const supported=(claim:string)=>refs.some(r=>/^https:\/\//.test(r.url)&&r.claims.includes(claim));
 secondary=secondary.filter(s=>supported('secondary:'+s));themes=themes.filter(t=>supported('theme:'+t));
 const verified=!!primary&&refs.some(r=>r.url&&r.claims.includes('primaryIndustry'));
 return {symbol,companyName:names.get(symbol)||seed?.name||symbol,officialSector:official,officialSectorCode:official?code:null,primaryIndustry:verified?primary:null,secondaryIndustries:unique(secondary.filter(s=>s!==primary)),subIndustry:verified?sub:null,themes:unique(themes),products:unique(products),businessDescription:business,sourceReferences:refs,confidence:verified?refs.some(r=>r.kind==='industry-research')?'Medium':'High':official||business?'Medium':'Low',verifiedAt:refs.map(r=>r.verifiedAt).filter(Boolean).sort().at(-1)||null,classificationVersion:TAXONOMY_VERSION,classificationStatus:verified?'verified':'pending',officialSectorStatus:official?'verified':'unavailable',industryInformationStatus:official&&verified&&business?'complete':official||verified||business?'partial':'unavailable',industryStrengthStatus:'unavailable'};
}
export const INDUSTRY_FILTERS=[{id:'all',label:'全部市場'},...Object.entries(OFFICIAL_INDUSTRIES).map(([code,label])=>({id:'official:'+code,label})),...unique([...INDUSTRY_TAXONOMY.semiconductor,...INDUSTRY_TAXONOMY.server,...INDUSTRY_TAXONOMY.pcb,...INDUSTRY_TAXONOMY.optical,...INDUSTRY_TAXONOMY.engineering,...INDUSTRY_TAXONOMY.thermal,...INDUSTRY_TAXONOMY.components]).map(label=>({id:'fine:'+label,label:label==='散熱／熱管理'?'散熱':label})),...INDUSTRY_TAXONOMY.themes.map(label=>({id:'theme:'+label,label})),...FUND_SECTORS.map(s=>({id:'research:'+s.name,label:s.name+'（研究板塊）'}))];
export function canonicalIndustryFilter(filter:string){const [level,...parts]=filter.split(':');const value=parts.join(':');if(['水冷接頭','水冷快接頭','水冷快接頭 QD'].includes(value))return level==='fine'?'fine:水冷快接頭 QD':level==='theme'?'theme:水冷快接頭':filter;return filter;}
export function matchesIndustry(c:any,filter:string){filter=canonicalIndustryFilter(filter);if(filter==='all')return true;const [level,...parts]=filter.split(':'),value=parts.join(':');if(level==='research')return fundSectorDefinition(value)?.ids.includes(String(c.symbol??c.id??''))===true;if(level==='official')return c.officialSectorCode===value;if(level==='fine')return c.classificationStatus==='verified'&&(c.primaryIndustry===value||c.secondaryIndustries?.includes(value)||INDUSTRY_TAXONOMY.thermal.includes(value)&&c.products?.includes(value))||c.secondaryIndustries?.includes(value)&&c.sourceReferences?.some((r:any)=>r.claims?.includes('secondary:'+value)&&/^https:\/\//.test(r.url))===true;if(level==='theme')return c.themes?.includes(value)===true;return false;}
export function uniqueIndustryRows<T>(rows:T[],key:(r:T)=>string){return [...new Map(rows.map(r=>[key(r),r])).values()];}
