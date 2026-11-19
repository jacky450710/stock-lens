import catalog from './data/stocks.json';

const named:Record<string,string>={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',middot:'·',ndash:'–',mdash:'—',rsquo:'’'};

/** Decode names as text in both browser and Worker. Never interpret markup. */
export function decodeStockName(value:unknown){
 if(typeof value!=='string')return '';
 return value.replace(/&(#(?:x[0-9a-f]+|[0-9]+)|[a-z]+);/gi,(raw,entity:string)=>{
  if(!entity.startsWith('#'))return Object.hasOwn(named,entity.toLowerCase())?named[entity.toLowerCase()]:raw;
  const hex=entity[1]?.toLowerCase()==='x',point=Number.parseInt(entity.slice(hex?2:1),hex?16:10);
  return point>0&&point<=0x10ffff&&(point<0xd800||point>0xdfff)?String.fromCodePoint(point):raw;
 }).trim();
}

export function chineseStockName(symbol:string,...names:unknown[]){
 if(symbol==='6643')return 'M31';
 const entry=catalog.stocks.find(s=>s.id===symbol);
 return [entry?.name,...names,entry?.fullName].map(decodeStockName).find(n=>n&&n!==symbol)||symbol;
}
export function visibleIndustry(industry:unknown){return typeof industry==='string'&&industry.trim()&&!/未取得|未判定|unavailable|unknown/i.test(industry)?industry:null;}
