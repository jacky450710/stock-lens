// Fine-grained business themes. Explicit overrides are used only where the company's core business is well-known and the generic MOPS business text is too broad.
export const themeEvidence:Record<string,{theme:string;source:string}>= {
 '2330':{theme:'半導體／先進製程晶圓代工',source:'https://www.tsmc.com/static/chinese/abouttsmc.htm'},
 '2303':{theme:'半導體／成熟製程晶圓代工',source:'https://www.umc.com/zh-TW'},
 '2454':{theme:'半導體／IC設計與運算平台',source:'https://www.mediatek.tw/'},
 '3443':{theme:'AI晶片／ASIC設計服務',source:'https://www.guc-asic.com/tw'},
 '2344':{theme:'記憶體／利基型 DRAM',source:'https://www.winbond.com/'},
 '2337':{theme:'記憶體／NOR Flash',source:'https://www.macronix.com/'},
 '2408':{theme:'記憶體／DRAM',source:'https://www.nanya.com/'},
 '3260':{theme:'記憶體／模組與 SSD',source:'https://www.adata.com/'},
 '8271':{theme:'記憶體／模組與 SSD',source:'https://www.apacer.com/'},
 '8299':{theme:'記憶體／NAND 控制晶片',source:'https://www.phison.com/'},
 '6239':{theme:'記憶體／封裝測試',source:'https://www.pti.com.tw/zh/'},
 '8150':{theme:'半導體／封裝測試',source:'https://www.chipmos.com/'},
 '2383':{theme:'AI基建／高速 CCL',source:'https://www.elite-material.com/'},
 '3017':{theme:'AI基建／散熱與液冷',source:'https://www.avc.co/'},
 '3324':{theme:'AI基建／液冷與熱交換',source:'https://www.aura.com.tw/'},
 '8996':{theme:'AI基建／熱交換與液冷',source:'https://www.kaori.com.tw/'},
 '6669':{theme:'AI基建／AI Server',source:'https://www.wiwynn.com/'},
 '2317':{theme:'AI基建／AI Server',source:'https://www.honhai.com/'},
 '3231':{theme:'AI基建／AI Server',source:'https://www.wistron.com/'},
 '2376':{theme:'AI基建／AI Server',source:'https://www.gigabyte.com/'},
 '2345':{theme:'AI基建／高速網路交換器',source:'https://www.accton.com/'},
 '2368':{theme:'AI基建／高速 PCB',source:'https://www.goldencircuits.com/'},
 '3037':{theme:'AI基建／高階 PCB／IC載板',source:'https://www.unimicron.com/'},
 '8046':{theme:'AI基建／IC載板',source:'https://www.nanyapcb.com.tw/'},
 '2308':{theme:'AI基建／電源與資料中心電力',source:'https://www.deltaww.com/'},
 '3665':{theme:'AI基建／高速連接與線束',source:'https://www.bizlinktech.com/'},
 '3711':{theme:'先進封裝／封裝測試',source:'https://www.aseglobal.com/'},
};

const industryNames:Record<string,string>={'01':'水泥','02':'食品','03':'塑膠','04':'紡織','05':'電機機械','06':'電器電纜','08':'玻璃陶瓷','09':'造紙','10':'鋼鐵','11':'橡膠','12':'汽車','14':'營建','15':'航運','16':'觀光餐旅','17':'金融','18':'百貨零售','19':'綜合產業','20':'化學','21':'生技醫療','22':'油電燃氣','23':'半導體','24':'電腦周邊','25':'光電','26':'通信網路','27':'電子零組件','28':'電子通路','29':'其他電子','30':'資訊服務','31':'數位平台','32':'綠能環保','33':'數位雲端','34':'運動休閒','35':'居家生活'};

// Order matters: narrow themes must be evaluated before broad industries.
const themeRules:[string,RegExp][]=[
 ['記憶體／HBM',/\bHBM\b|HIGH.?BANDWIDTH MEMORY|高頻寬記憶體/],
 ['記憶體／利基型 DRAM',/利基型.*DRAM|SPECIALTY DRAM|利基.*記憶體|客製化記憶體/],
 ['記憶體／DRAM',/\bDRAM\b|動態隨機存取/],
 ['記憶體／NAND Flash',/\bNAND\b|NAND FLASH/],
 ['記憶體／NOR Flash',/\bNOR\b|NOR FLASH/],
 ['記憶體／NAND 控制晶片',/記憶體控制|快閃.*控制|NAND.*控制|SSD.*控制/],
 ['記憶體／模組與 SSD',/記憶體模組|儲存模組|固態硬碟|\bSSD\b/],
 ['記憶體／封裝測試',/記憶體.*封裝|記憶體.*測試|DRAM.*測試|FLASH.*測試/],
 ['記憶體／設備材料',/記憶體.*設備|記憶體.*材料/],
 ['先進封裝／CoWoS',/COWOS|CO-WOS|先進封裝.*晶圓|2\.5D|3D IC/],
 ['先進封裝／封裝測試',/先進封裝|封裝|測試服務|測試代工/],
 ['AI基建／CPO／矽光子',/\bCPO\b|矽光子|SILICON PHOTONICS|光電共封裝/],
 ['AI基建／高速光通訊',/800G|1\.6T|高速光通訊|光收發|光模組/],
 ['AI基建／高速網路交換器',/高速.*交換器|資料中心.*交換器|ETHERNET SWITCH|交換器|路由器/],
 ['AI基建／高速 CCL',/HIGH.?SPEED.*CCL|高頻高速.*銅箔基板|銅箔基板|銅箔積層|\bCCL\b/],
 ['PCB／銅箔',/電解銅箔|壓延銅箔|銅箔材料/],
 ['PCB／玻纖布',/玻璃纖維布|玻纖布|電子級玻纖/],
 ['PCB／ABF 載板',/ABF.*載板|載板.*ABF/],
 ['PCB／BT 載板',/BT.*載板|載板.*BT/],
 ['PCB／HDI',/高密度互連|\bHDI\b/],
 ['AI基建／高速 PCB',/高速.*PCB|高階.*PCB|HDI|印刷電路板|\bPCB\b/],
 ['AI基建／IC載板',/IC載板|積體電路載板|封裝載板|ABF載板/],
 ['AI基建／液冷與熱交換',/液冷|水冷|CDU|冷板|熱交換器|熱交換/],
 ['AI基建／散熱模組',/散熱|熱導管|均熱板|VAPOR CHAMBER|風扇/],
 ['AI基建／BBU／備援電池',/\bBBU\b|BATTERY BACKUP|備援電池|電池備援/],
 ['AI基建／電源與資料中心電力',/資料中心.*電源|電源供應|不斷電|UPS|電源轉換|POWER SUPPLY/],
 ['AI基建／高速連接器',/高速.*連接器|高速.*線束|高速.*連接線|連接器|連接線/],
 ['AI基建／機殼與滑軌',/伺服器.*機殼|機櫃|滑軌|RAIL KIT|SERVER CHASSIS/],
 ['AI基建／AI Server',/AI.*伺服器|GPU.*伺服器|伺服器|SERVER/],
 ['AI晶片／ASIC',/\bASIC\b|客製化.*晶片|特殊應用積體電路/],
 ['半導體／先進製程設備',/半導體設備|晶圓設備|製程設備|檢測設備|探針卡/],
 ['半導體／材料',/矽晶圓|特用氣體|電子級化學|光阻|靶材/],
 ['半導體／晶圓代工',/晶圓代工/],
 ['半導體／IC設計',/IC設計|積體電路設計|晶片設計/],
 ['PCB／軟板',/軟性.*電路板|軟板|\bFPC\b/],
 ['網通／光通訊',/光通訊|光纖通訊|雷射二極體/],
 ['通訊／低軌衛星',/低軌衛星|LEO.*衛星|衛星通訊/],
 ['網通／無線通訊',/無線通訊|無線網路|WIFI|WI-FI/],
 ['電腦／筆電與系統',/筆記型電腦|筆電|桌上型電腦/],
 ['光電／顯示與面板',/液晶|面板|顯示器/],
 ['光電／鏡頭與光學',/鏡頭|光學元件/],
 ['電子／被動元件',/電容|電阻|電感/],
 ['生技／新藥研發',/新藥|臨床試驗/],['生技／原料藥',/原料藥/],['生技／醫療器材',/醫療器材|醫材/],['生技／製藥',/製藥|藥品/],
 ['機械／自動化與機器人',/機器人|工業自動化|自動化設備/],['機械／傳動元件',/滾珠螺桿|線性滑軌|傳動元件/],
 ['綠能／太陽能',/太陽能/],['綠能／儲能',/儲能|動力電池/],['電力／重電設備',/變壓器|配電盤|重電/],
 ['國防／軍工航太',/軍工|國防|航太|無人機|飛彈/],
 ['汽車／汽車零組件',/汽車零組件|車用零組件|汽車零件/],
 ['鋼鐵／鋼鐵材料',/鋼鐵|不鏽鋼|特殊鋼/],['塑化／石化材料',/石化|塑化|塑膠原料/],
 ['航運／貨櫃',/貨櫃/],['航運／散裝',/散裝/],['航運／航空',/航空運輸|航空客貨/]
];

export type MarketThemeHierarchy={majorIndustry:string;fundTheme:string;segment:string};
export function marketThemeHierarchy(theme:string):MarketThemeHierarchy{
 const [head,...rest]=theme.split('／'),segment=rest.join('／')||head;
 if(head==='記憶體')return{majorIndustry:'半導體',fundTheme:'記憶體',segment};
 if(head==='先進封裝')return{majorIndustry:'半導體',fundTheme:'先進封裝',segment};
 if(head==='半導體')return{majorIndustry:'半導體',fundTheme:segment.includes('設備')?'半導體設備':segment.includes('材料')?'半導體材料':'晶片與製造',segment};
 if(head==='AI基建'||head==='AI晶片')return{majorIndustry:'AI',fundTheme:head==='AI基建'?'AI基礎建設':'AI晶片',segment};
 if(head==='PCB')return{majorIndustry:'PCB與材料',fundTheme:'PCB供應鏈',segment};
 if(head==='網通'||head==='通訊')return{majorIndustry:segment.includes('光')?'光通訊':'網通',fundTheme:head,segment};
 if(head==='機械')return{majorIndustry:segment.includes('機器人')?'機器人':'機械',fundTheme:head,segment};
 if(head==='電力'||head==='綠能')return{majorIndustry:'電力與能源',fundTheme:head,segment};
 if(head==='航運')return{majorIndustry:'航運物流',fundTheme:'航運',segment};
 if(head==='國防')return{majorIndustry:'軍工',fundTheme:'國防航太',segment};
 if(head==='汽車')return{majorIndustry:'汽車零組件',fundTheme:'汽車供應鏈',segment};
 if(head==='生技')return{majorIndustry:'生技醫療',fundTheme:'生技',segment};
 if(head==='金融'||theme==='金融')return{majorIndustry:'金融',fundTheme:'金融',segment:'金融'};
 return{majorIndustry:head||'其他',fundTheme:head||'其他',segment};
}

export function marketTheme(id:string,company:any){
 if(themeEvidence[id])return themeEvidence[id].theme;
 const text=[company?.['主要經營業務'],company?.BusinessScope,company?.['公司名稱'],company?.CompanyName].filter(Boolean).join(' ').toUpperCase();
 const found=themeRules.find(([,pattern])=>pattern.test(text));if(found)return found[0];
 const code=String(company?.['產業別']||company?.IndustryCode||'').trim().padStart(2,'0');return industryNames[code]||'其他族群';
}
