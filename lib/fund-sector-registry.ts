/** Owner-curated research baskets. Not official industries or a mutually exclusive market partition. */
export const FUND_SECTOR_VERSION='research-sectors-v82';
export type FundSectorDefinition={name:string;major:string;theme:string;description:string;ids:string[];notes?:Record<string,string>};
const sector=(name:string,major:string,theme:string,description:string,ids:string):FundSectorDefinition=>({name,major,theme,description,ids:ids.split(' ')});
export const FUND_SECTORS:FundSectorDefinition[]=[
 {...sector('電源及能源管理','電子零組件','電源與能源','電源供應、轉換與能源管理研究觀察。','2308 2301 6412 6282 3015 6203 3078 3032 2457 8109 3290'),notes:{'3290':'Owner指定延伸觀察；非電源主業分類'}},
 sector('封裝散熱零組件','電子零組件','熱管理','散熱模組、風扇與熱管理零組件；不混入伺服器代工股。','3653 3017 3324 2421 3483 6230 3338 6275'),
 sector('液冷與熱交換','電子零組件','熱管理','液冷、熱交換與設備供應鏈；與散熱模組可有明列的重疊成員。','8996 3017 3324 6125 2241 1587'),
 sector('AI Server／伺服器代工','電腦及週邊','AI基礎建設','伺服器整機、代工與系統廠研究觀察，非全公司營收均來自AI。','2382 2317 3231 6669 2356 2376 2377 2353 4938'),
 sector('晶圓代工','半導體','晶圓製造','涵蓋先進、成熟與化合物半導體製程，不將全部成員稱為先進製程。','2330 2303 5347 6770 3707 2342 3105 8086'),
 sector('銅箔基板 CCL','電子零組件','高階電路板','銅箔基板核心研究名單；不為湊數混入PCB與銅箔廠。','2383 6274 6213 4989'),
 sector('高階 PCB／IC 載板','電子零組件','高階電路板','印刷電路板與IC載板研究名單。','3037 8046 3189 2368 3044 2313 4958 5469'),
 sector('高速網路／光通訊 CPO','通信網路','高速傳輸','交換器、寬頻網通與光通訊供應鏈；CPO為研究題材而非各公司已驗證營收占比。','2345 3596 6285 5388 3450 3363 3163 4979 4908 6442'),
 sector('DRAM／記憶體','半導體','記憶體','包含DRAM、Flash、控制IC、模組與記憶體封測，不把所有成員標成DRAM製造商。','2408 2344 2337 8299 3260 8271 4967 2451 6239'),
 sector('客製化 ASIC／矽智財','半導體','IC設計與IP','客製化晶片設計服務、運算晶片與矽智財研究觀察。','3035 3443 3661 2454 6533 6643 3529'),
 sector('半導體封裝測試','半導體','封裝測試','封裝、晶圓與成品測試；記憶體封測可與記憶體板塊重疊。','3711 2449 6239 8150 2441 3264 6147 8131'),
 sector('塑化與石化','塑膠與化學','基礎材料','塑膠、石化與上游原料研究名單。','1301 1303 1326 6505 1314 1304 1308 1309'),
 sector('生技與製藥','生技醫療','藥品與研發','製藥、新藥與生技研究名單；不等同所有公司產品已獲核准。','1795 4105 4157 4743 4747 6446 6472 6547'),
];
export const fundSectorDefinition=(name:string)=>FUND_SECTORS.find(s=>s.name===name);
export const fundSectorMemberships=(id:string)=>FUND_SECTORS.filter(s=>s.ids.includes(id));
