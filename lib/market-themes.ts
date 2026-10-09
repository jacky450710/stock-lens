import companySource from './data/company-classification-source.json';
import {industryClassificationEngine,type IndustryClassification} from './industry-classification';
export type ClassificationConfidence='High'|'Medium'|'Low';
export type StockClassification={primarySector:string;theme:string;subSector:string;tags:string[];classificationSource:string;classificationConfidence:ClassificationConfidence;lastVerified:string;sourceUrl?:string}&Partial<IndustryClassification>;
export const CLASSIFICATION_VERSION='2026-09-13-v3';
const verifiedAt='2026-09-09',verifiedSource='公司公開資訊／官方產品頁（Stock Lens 人工覆核）';
const V=(primarySector:string,theme:string,subSector:string,tags:string[]=[],sourceUrl?:string):StockClassification=>({primarySector,theme,subSector,tags,classificationSource:verifiedSource,classificationConfidence:'High',lastVerified:verifiedAt,...(sourceUrl?{sourceUrl}:{})});

// Exact-symbol registry: keyed by normalized stock code, never by list index.
export const verifiedClassifications:Record<string,StockClassification>={
 '2330':V('半導體','晶圓製造','先進製程晶圓代工',['先進製程','晶圓代工','AI','CoWoS','HPC'],'https://www.tsmc.com/static/chinese/abouttsmc.htm'),
 '2303':V('半導體','晶圓製造','成熟製程晶圓代工',['成熟製程','晶圓代工'],'https://www.umc.com/zh-TW'),
 '5347':V('半導體','晶圓製造','成熟製程晶圓代工',['特殊製程','晶圓代工']), '6770':V('半導體','晶圓製造','成熟製程晶圓代工',['記憶體製造','晶圓代工']),
 '2454':V('半導體','IC設計','手機與運算平台IC',['SoC','通訊IC'],'https://www.mediatek.tw/'), '3034':V('半導體','IC設計','顯示驅動IC',['顯示驅動','SoC']), '2379':V('半導體','IC設計','網路通訊IC',['Wi-Fi','乙太網路']),
 '3661':V('半導體','AI晶片','ASIC設計服務',['ASIC','先進製程']), '3443':V('半導體','AI晶片','ASIC設計服務',['ASIC','IP'],'https://www.guc-asic.com/tw'), '3035':V('半導體','IC設計','ASIC設計服務',['ASIC']),
 '3529':V('半導體','矽智財','記憶體IP',['IP','嵌入式記憶體']), '6643':V('半導體','矽智財','高速介面IP',['IP','高速介面']),
 '2344':V('半導體','記憶體','利基型DRAM',['DRAM','NOR Flash'],'https://www.winbond.com/'), '2408':V('半導體','記憶體','DRAM',['DRAM'],'https://www.nanya.com/'), '2337':V('半導體','記憶體','NOR Flash',['NOR Flash'],'https://www.macronix.com/'),
 '8299':V('半導體','記憶體','NAND控制IC',['NAND','SSD控制器'],'https://www.phison.com/'), '3260':V('半導體','記憶體','模組與SSD',['記憶體模組','SSD'],'https://www.adata.com/'), '8271':V('半導體','記憶體','模組與SSD',['工控儲存','SSD'],'https://www.apacer.com/'),
 '4967':V('半導體','記憶體','模組與SSD',['記憶體模組','SSD']), '2451':V('半導體','記憶體','模組與SSD',['工控儲存','記憶體模組']), '6239':V('半導體','記憶體','記憶體封裝測試',['DRAM測試','Flash測試'],'https://www.pti.com.tw/zh/'),
 '8150':V('半導體','封裝測試','顯示驅動與記憶體封測',['封裝','測試'],'https://www.chipmos.com/'), '2449':V('半導體','封裝測試','晶圓測試',['測試代工']), '3711':V('半導體','先進封裝','封裝測試',['先進封裝','測試'],'https://www.aseglobal.com/'), '3374':V('半導體','先進封裝','晶圓級封裝',['WLCSP','晶圓級封裝']),
 '3131':V('半導體','半導體設備','濕製程設備',['清洗','蝕刻']), '3583':V('半導體','半導體設備','製程設備',['濕製程','自動化']), '6196':V('半導體','半導體設備','設備整合與廠務',['設備整合','自動化']),
 '6139':V('半導體','半導體設備','高科技廠務工程',['無塵室','機電工程']), '5536':V('半導體','半導體設備','高科技廠務工程',['無塵室','機電工程']), '6187':V('半導體','半導體設備','自動化設備',['封裝設備','自動化']),
 '5443':V('半導體','半導體設備','製程與檢測設備',['面板設備','半導體設備']), '2467':V('半導體','半導體設備','熱製程設備',['壓合','烘烤']), '3413':V('半導體','半導體設備','製程零組件',['腔體','設備零組件']),
 '3680':V('半導體','半導體材料','光罩載具',['EUV','光罩盒']), '6488':V('半導體','半導體材料','矽晶圓',['矽晶圓']), '3532':V('半導體','半導體材料','再生晶圓',['再生晶圓']), '4770':V('半導體','半導體材料','電子級化學品',['特用化學']),
 '8021':V('PCB與材料','PCB設備材料','鑽針與銑刀',['PCB鑽針','微型鑽針']), '2367':V('PCB與材料','PCB供應鏈','PCB',['多層板','PCB']), '3037':V('PCB與材料','PCB供應鏈','高階PCB與IC載板',['HDI','載板'],'https://www.unimicron.com/'),
 '8046':V('PCB與材料','PCB供應鏈','IC載板',['ABF載板','BT載板'],'https://www.nanyapcb.com.tw/'), '2383':V('PCB與材料','PCB材料','高速CCL',['CCL','低損耗材料'],'https://www.elite-material.com/'), '6274':V('PCB與材料','PCB材料','高速CCL',['CCL','Low DK']),
 '6213':V('PCB與材料','PCB材料','高速CCL',['CCL','無鹵材料']), '2368':V('PCB與材料','PCB供應鏈','高速PCB',['PCB','AI Server'],'https://www.goldencircuits.com/'), '4958':V('PCB與材料','PCB供應鏈','PCB與軟板',['PCB','FPC']),
 '2313':V('PCB與材料','PCB供應鏈','PCB',['HDI','多層板']), '3044':V('PCB與材料','PCB供應鏈','PCB',['多層板','車用PCB']), '5469':V('PCB與材料','PCB供應鏈','PCB',['PCB']), '3189':V('PCB與材料','PCB供應鏈','IC載板',['ABF載板','BT載板']),
 '3017':V('AI','AI基礎建設','散熱與液冷',['風扇','熱管','液冷'],'https://www.avc.co/'), '3324':V('AI','AI基礎建設','液冷與熱交換',['液冷','熱交換器'],'https://www.aura.com.tw/'), '8996':V('AI','AI基礎建設','液冷與熱交換',['CDU','熱交換器'],'https://www.kaori.com.tw/'),
 '3653':V('AI','AI基礎建設','散熱與液冷',['均熱板','水冷']), '6230':V('AI','AI基礎建設','散熱模組',['熱管','均熱板']), '2421':V('AI','AI基礎建設','散熱風扇',['風扇','馬達']),
 '3013':V('AI','AI基礎建設','伺服器機殼',['機殼','機櫃']), '8210':V('AI','AI基礎建設','伺服器機殼',['機殼','機櫃']), '6669':V('AI','AI基礎建設','AI Server',['GPU Server','ODM'],'https://www.wiwynn.com/'),
 '2317':V('AI','AI基礎建設','AI Server',['GPU Server','系統整合'],'https://www.honhai.com/'), '3231':V('AI','AI基礎建設','AI Server',['GPU Server','ODM'],'https://www.wistron.com/'), '2382':V('AI','AI基礎建設','AI Server',['GPU Server','ODM']),
 '2356':V('AI','AI基礎建設','AI Server',['Server ODM','筆電ODM']), '2376':V('AI','AI基礎建設','AI Server',['Server','主機板'],'https://www.gigabyte.com/'), '2308':V('AI','AI基礎建設','電源與資料中心電力',['電源','UPS'],'https://www.deltaww.com/'),
 '2345':V('AI','AI基礎建設','高速網路交換器',['交換器','資料中心網路'],'https://www.accton.com/'), '6285':V('網通','網路設備','無線網通',['Wi-Fi','網通模組']), '5388':V('網通','網路設備','寬頻網通',['路由器','寬頻設備']),
 '4979':V('光通訊','光通訊供應鏈','光通訊元件',['光收發','磊晶']), '3081':V('光通訊','光通訊供應鏈','光通訊磊晶',['雷射','磊晶']), '3450':V('光通訊','光通訊供應鏈','光收發模組',['光通訊','光收發']),
 '6446':V('生技醫療','新藥','蛋白質新藥',['血液疾病','新藥']), '6589':V('生技醫療','生物製劑','生物相似藥與CDMO',['單株抗體','CDMO']), '4174':V('生技醫療','新藥','癌症新藥',['腫瘤','新藥']),
 '4162':V('生技醫療','新藥','癌症新藥',['胰臟癌','新藥']), '6547':V('生技醫療','疫苗','疫苗研發製造',['疫苗']), '4142':V('生技醫療','疫苗','疫苗製造',['流感疫苗']),
 '1795':V('生技醫療','製藥','學名藥與新藥',['學名藥','癌症藥']), '4105':V('生技醫療','製藥','處方藥',['藥品']), '4743':V('生技醫療','新藥','免疫與纖維化新藥',['新藥','免疫']), '4128':V('生技醫療','新藥','植物新藥',['新藥']),
 '2072':V('電力與能源','離岸風電','水下基礎',['離岸風電','水下基礎']), '9958':V('電力與能源','離岸風電','水下基礎與鋼構',['離岸風電','鋼構']), '6873':V('電力與能源','再生能源','綠能工程與售電',['太陽能','儲能']),
 '1513':V('電力與能源','重電','變壓器與配電設備',['變壓器','GIS']), '1519':V('電力與能源','重電','變壓器',['變壓器']), '1503':V('電力與能源','重電','配電與重電設備',['配電盤','變壓器']),
 '1609':V('電力與能源','重電','電力設備與系統',['重電','電纜']), '1514':V('電力與能源','重電','變壓器與配電設備',['變壓器','配電']), '1608':V('電力與能源','電纜','電力電纜',['電纜']), '1618':V('電力與能源','電纜','電力電纜',['電纜']),
 '2881':V('金融','金融服務','金控',['銀行','保險']), '2882':V('金融','金融服務','金控',['銀行','保險']), '2884':V('金融','金融服務','金控',['銀行']), '2885':V('金融','金融服務','金控',['銀行','證券']),
 '2886':V('金融','金融服務','金控',['銀行','證券']), '2887':V('金融','金融服務','金控',['銀行','保險']), '2891':V('金融','金融服務','金控',['銀行']), '2892':V('金融','金融服務','金控',['銀行']),
 '5880':V('金融','金融服務','金控',['銀行','保險']), '5876':V('金融','金融服務','銀行',['銀行']), '2834':V('金融','金融服務','銀行',['銀行']),
 '2603':V('航運物流','海運','貨櫃航運',['貨櫃']), '2609':V('航運物流','海運','貨櫃航運',['貨櫃']), '2615':V('航運物流','海運','貨櫃航運',['貨櫃']),
 '2606':V('航運物流','海運','散裝航運',['散裝']), '2605':V('航運物流','海運','散裝航運',['散裝']), '2612':V('航運物流','海運','散裝航運',['散裝']), '2637':V('航運物流','海運','散裝航運',['散裝']),
 '2610':V('航運物流','航空','航空運輸',['航空']), '2618':V('航運物流','航空','航空運輸',['航空']),
};

// Correct MOPS codes. The previous table was shifted after code 20.
const officialIndustries:Record<string,string>={'01':'水泥','02':'食品','03':'塑膠','04':'紡織','05':'電機機械','06':'電器電纜','08':'玻璃陶瓷','09':'造紙','10':'鋼鐵','11':'橡膠','12':'汽車','14':'營建','15':'航運','16':'觀光餐旅','17':'金融','18':'貿易百貨','20':'其他','21':'化學','22':'生技醫療','23':'油電燃氣','24':'半導體','25':'電腦周邊','26':'光電','27':'通信網路','28':'電子零組件','29':'電子通路','30':'資訊服務','31':'其他電子','32':'文化創意','33':'農業科技','34':'電子商務','35':'綠能環保','36':'數位雲端','37':'運動休閒','38':'居家生活'};
type Rule={primarySector:string;theme:string;subSector:string;tags:string[];pattern:RegExp};
const rules:Rule[]=[
 {primarySector:'半導體',theme:'記憶體',subSector:'HBM',tags:['HBM'],pattern:/\bHBM\b|高頻寬記憶體/}, {primarySector:'半導體',theme:'記憶體',subSector:'利基型DRAM',tags:['DRAM'],pattern:/利基型.{0,8}DRAM|SPECIALTY DRAM/},
 {primarySector:'半導體',theme:'記憶體',subSector:'模組與SSD',tags:['記憶體模組','SSD'],pattern:/記憶體模組|固態硬碟|\bSSD\b/}, {primarySector:'半導體',theme:'記憶體',subSector:'NAND控制IC',tags:['NAND','控制IC'],pattern:/NAND.{0,12}控制|快閃記憶體.{0,12}控制/},
 {primarySector:'半導體',theme:'半導體設備',subSector:'製程設備',tags:['半導體設備'],pattern:/半導體.{0,12}(製程|檢測|清洗|設備)|晶圓.{0,8}設備/},
 {primarySector:'PCB與材料',theme:'PCB材料',subSector:'高速CCL',tags:['CCL'],pattern:/高頻高速.{0,12}銅箔基板|銅箔積層板|\bCCL\b/}, {primarySector:'PCB與材料',theme:'PCB供應鏈',subSector:'PCB',tags:['PCB'],pattern:/印刷電路板|軟性電路板|\bPCB\b/},
 {primarySector:'AI',theme:'AI基礎建設',subSector:'液冷與熱交換',tags:['液冷','熱交換'],pattern:/液冷|水冷|\bCDU\b|熱交換器/}, {primarySector:'AI',theme:'AI基礎建設',subSector:'AI Server',tags:['AI Server'],pattern:/AI.{0,8}伺服器|GPU.{0,8}伺服器/},
 {primarySector:'生技醫療',theme:'新藥',subSector:'新藥研發',tags:['新藥'],pattern:/新藥.{0,12}(研發|臨床)|臨床試驗/}, {primarySector:'電力與能源',theme:'離岸風電',subSector:'風電工程與零組件',tags:['離岸風電'],pattern:/離岸風電|風力發電.{0,12}(工程|設備|零組件)/},
 {primarySector:'電力與能源',theme:'重電',subSector:'變壓器與配電設備',tags:['重電'],pattern:/變壓器|配電盤|氣體絕緣開關/}, {primarySector:'航運物流',theme:'海運',subSector:'貨櫃航運',tags:['貨櫃'],pattern:/貨櫃.{0,8}(運輸|航運)/}, {primarySector:'航運物流',theme:'海運',subSector:'散裝航運',tags:['散裝'],pattern:/散裝.{0,8}(運輸|航運)/},
];

for(const c of Object.values(verifiedClassifications)){if(c.primarySector==='AI'){c.primarySector=/網路|交換器/.test(c.subSector)?'網通':/Server|機殼/.test(c.subSector)?'電腦周邊':'電子零組件';c.tags=[...new Set([...c.tags,'AI'])]}}
const reviewedSources:Record<string,string>={
 '8021':'https://www.topoint.tw/tw/about/公司簡介',
 '6139':'https://www.lkeng.com.tw/',
 '6446':'https://www.pharmaessentia.com/pipeline/pipeline',
 '6589':'https://www.eirgenix.com/about-eirgenix',
 '2072':'https://www.cwptw.com/'
};
const broadSectors:Record<string,string>={'01':'水泥','02':'食品','03':'塑化','04':'紡織','05':'電機機械','06':'電器電纜','08':'玻璃陶瓷','09':'造紙','10':'鋼鐵','11':'橡膠','12':'汽車','14':'營建','15':'航運物流','16':'觀光餐旅','17':'金融','21':'化學','22':'生技醫療','23':'油電燃氣','24':'半導體','25':'電腦周邊','26':'光電','27':'網通','28':'電子零組件','29':'電子通路','30':'資訊服務','32':'文化創意','33':'農業科技','34':'電子商務','35':'綠能環保','36':'數位雲端','37':'運動休閒','38':'居家生活'};
export const officialIndustryName=(code:unknown)=>broadSectors[String(code??'').trim().padStart(2,'0')]||null;
export const normalizeId=(value:unknown)=>String(value??'').trim().replace(/\.0$/,'');
const officialCode=(company:any)=>String(company?.['產業別']??company?.IndustryCode??'').trim().padStart(2,'0');
function legacyClassification(id:unknown,company:any):StockClassification{
 const key=normalizeId(id),seed=(companySource.companies as Record<string,any>)[key];
 const providedId=company?.['公司代號']??company?.SecuritiesCompanyCode??company?.symbol;
 if(providedId!=null&&normalizeId(providedId)!==key)company=null;
 company=company||seed;
 const verified=verifiedClassifications[key];
 if(verified){const sourceUrl=reviewedSources[key]||verified.sourceUrl;
  if(sourceUrl)return {...verified,sourceUrl,lastVerified:reviewedSources[key]?'2026-09-13':verified.lastVerified,classificationSource:'manualVerified: '+sourceUrl};
  // Legacy entries without linked evidence are not treated as verified fine sectors.
  return {...verified,subSector:'待分類',classificationConfidence:'Medium',classificationSource:'既有主題紀錄（細分類待驗證）',tags:[...verified.tags],lastVerified:verified.lastVerified};
 }
 const business=String(company?.['主要經營業務']??company?.BusinessScope??'').normalize('NFKC').toUpperCase();
 if(business){const matches=rules.filter(rule=>rule.pattern.test(business));if(matches.length===1){const m=matches[0];return{primarySector:m.primarySector,theme:m.theme,subSector:'待分類',tags:m.tags,classificationSource:'companyBusiness: 公司公開主要經營業務（主題待驗證）',classificationConfidence:'Medium',lastVerified:company?.lastVerified||verifiedAt}}}
 const code=officialCode(company),broad=broadSectors[code];
 if(broad)return{primarySector:broad,theme:'產業基礎分類',subSector:'待分類',tags:[],classificationSource:'officialIndustry: '+(company?.sourceUrl||'TWSE／TPEx 官方公司資料')+' #'+code,classificationConfidence:'Medium',lastVerified:company?.lastVerified||verifiedAt};
 return{primarySector:'其他／待分類',theme:'待分類',subSector:'待分類',tags:[],classificationSource:'fallback: 無可靠分類證據',classificationConfidence:'Low',lastVerified:company?.lastVerified||''};
}

export function classifyStock(id:unknown,company:any):StockClassification{
 const key=normalizeId(id),legacy=legacyClassification(key,company),c=industryClassificationEngine(key,company,legacy);
 return {...legacy,...c,subSector:c.subIndustry||'待分類',tags:[...c.themes],classificationConfidence:c.confidence,lastVerified:c.verifiedAt||legacy.lastVerified,classificationSource:c.classificationStatus==='verified'?'verified taxonomy: '+c.sourceReferences.filter(r=>r.claims.includes('primaryIndustry')).map(r=>r.url).join(' | '):legacy.classificationSource};
}

export type MarketThemeHierarchy={majorIndustry:string;fundTheme:string;segment:string};
export function marketTheme(id:string,company:any){const c=classifyStock(id,company);return c.subSector==='待分類'?'待分類':`${c.theme}／${c.subSector}`}
export function marketThemeHierarchy(theme:string):MarketThemeHierarchy{const [head,...parts]=theme.split('／'),segment=parts.join('／')||'待分類';if(head==='記憶體')return{majorIndustry:'半導體',fundTheme:'記憶體',segment};if(head==='AI基建')return{majorIndustry:'AI',fundTheme:'AI基礎建設',segment};if(head==='PCB')return{majorIndustry:'PCB與材料',fundTheme:'PCB供應鏈',segment};return{majorIndustry:head==='待分類'?'其他／待分類':head,fundTheme:head,segment}}
export const themeEvidence=Object.fromEntries(Object.entries(verifiedClassifications).filter(([,c])=>c.sourceUrl).map(([id,c])=>[id,{theme:`${c.theme}／${c.subSector}`,source:c.sourceUrl!}]));
