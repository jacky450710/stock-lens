type TrailPoint={px:number;py:number};
/** Real observed points only: at most3 dates and a bounded continuous tail, never a cross-chart chord. */
export function shortStarTrail<T extends TrailPoint>(points:T[],maxDistance=100):T[]{
 const valid=points.filter(p=>p&&Number.isFinite(p.px)&&Number.isFinite(p.py)).slice(-3),last=valid.at(-1);if(!last)return [];
 const tail=[last];let length=0;for(let i=valid.length-2;i>=0;i--){const p=valid[i],next=tail[0],distance=Math.hypot(p.px-next.px,p.py-next.py);if(length+distance>maxDistance)break;tail.unshift(p);length+=distance;}return tail;
}
const resonanceColors:Record<string,string>={collaboration:'#f4ce45',foreign:'#3ba7ff',trust:'#ff9b3d',dealer:'#bb6bff',abandon:'#ff5379'};
const quadrantColors:Record<string,string>={'加速流入':'#ea7957','流入放緩':'#d6a744','加速流出':'#21ad91','流出放緩':'#7797af'};
export const starTrailColor=(quadrant:string,resonance?:string)=>resonanceColors[resonance||'']||quadrantColors[quadrant]||'#7797af';
export function shortStarLabel(name:string){return name.replace('客製化 ASIC／矽智財','ASIC／IP').replace('高階 PCB／IC 載板','PCB／載板').replace('銅箔基板 CCL','CCL').replace('DRAM／記憶體','DRAM').replace('電源及能源管理','電源管理').replace('AI Server／伺服器代工','AI伺服器').replace('高速網路／光通訊 CPO','光通訊').replace('半導體封裝測試','封裝測試').replace('無晶圓廠系統單晶片／SoC','SoC').replace('半導體矽晶圓','矽晶圓').replace('液冷與熱交換','液冷熱換').replace('濕製程設備','濕製程').replace('貨櫃航運','貨櫃').replace('先進製程晶圓代工','晶圓代工').replace('記憶體與邏輯封裝測試','封裝測試').replace('NOR Flash','NOR').replace('利基型DRAM','利基DRAM').replace('PCB 鑽針與鑽刀','PCB鑽針').replace(/無晶圓廠.*(?:SoC|SOC).*/,'SoC').replace('及','／');}

// Break at words, keeping similar research baskets distinct.
const compactNames=new Map(Object.entries({
 '銀行／金控':'銀行\n金控','先進製程晶圓代工':'先進\n製程','成熟製程晶圓代工':'成熟\n製程',
 '封裝散熱零組件':'封裝\n散熱','液冷與熱交換':'液冷\n熱換','AI Server／伺服器代工':'AI\n代工',
 '高階 PCB／IC 載板':'PCB\n載板','高速網路／光通訊 CPO':'CPO','DRAM／記憶體':'記憶體',
 '客製化 ASIC／矽智財':'ASIC','塑化與石化':'塑化\n石化','生技與製藥':'生技\n製藥',
 '無塵室／廠務工程':'無塵室','光通訊零組件':'光通訊','BBU／電池模組':'BBU',
 '工業自動化／機器人零組件':'機器人','面板／顯示器':'面板','連接器／線束':'連接器',
 '機殼／機構件':'機殼','塑膠加工及電子材料':'塑膠\n加工','多層 PCB':'多層\nPCB',
 '利基型DRAM':'利基\nDRAM','高速網路交換器':'交換器','高速PCB':'高速\nPCB',
 '晶圓針測與 IC 成品測試':'晶圓\n針測','無晶圓廠系統單晶片設計':'SoC','高階PCB與IC載板':'高階\nPCB',
 '光電磊晶片':'磊晶片','AI Server':'AI\n主機','模組與SSD':'SSD\n模組','光纖被動元件':'光纖\n被動',
 '客製化積體電路設計服務':'IC\n設計','半導體封裝與測試':'封測','無塵室及機電工程':'機電\n工程',
 '記憶體與邏輯封裝測試':'記憶\n封測','光被動元件與光通訊模組':'光通\n模組','新藥研發與製造':'新藥',
 '生物相似藥與CDMO':'CDMO','PCB 鑽針與銑刀':'PCB\n鑽針','IC載板':'IC\n載板',
 '顯示驅動與記憶體封測':'驅動\n封測','NAND控制IC':'NAND\n控制','半導體設備':'半導體\n設備',
}));
const labelKey=(name:string)=>name.replace(/\s/g,'').toUpperCase();
function bubbleName(name:string){
 const leaf=(name.split(/[｜|]/).at(-1)||name).trim().replaceAll('/','／');
 const alias=compactNames.get(leaf);
 if(alias)return alias;
 const text=shortStarLabel(leaf).replace(/\s+/g,'');
 const parts=text.split(/[／、]/).filter(Boolean);
 if(parts.length===2&&parts.every(part=>part.length<=3))return parts.join('\n');
 if(parts.length>1)return parts[0];
 if(text.length<=3||/^[A-Za-z0-9]+$/.test(text))return text;
 const mid=Math.ceil(text.length/2);
 return text.slice(0,mid)+'\n'+text.slice(mid);
}
export function bubbleLabels(names:string[]){
 const used=new Set<string>(),labels=new Map<string,string>();
 for(const name of [...new Set(names)].sort()){
  const base=bubbleName(name);
  let label=base;
  if(used.has(labelKey(label))){
   const major=name.split(/[｜|]/)[0];
   if(major!==name)label=major.slice(-2)+'\n'+base.split('\n').at(-1);
   for(let i=2;used.has(labelKey(label));i++)label=base+' '+i;
  }
  labels.set(name,label);
  used.add(labelKey(label));
 }
 return labels;
}
