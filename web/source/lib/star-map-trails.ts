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
