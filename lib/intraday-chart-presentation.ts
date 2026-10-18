import {formatPrice} from './price-format';

/** Price-only presentation for intraday charts. Keep shared tick/decimal rules. */
export function formatIntradayPrice(value:unknown,symbol=''){return formatPrice(value,symbol).replaceAll(',','');}
export const CDP_CHART_LEVELS=['AH','NH','CDP','NL','AL'] as const;
/** Only label coordinates move; line/price coordinates are never altered. */
export function avoidCdpLabelOverlap<T extends {key:string;y:number}>(items:T[],top=32,bottom=168,gap=22){
 if(!items.length)return [];
 const sorted=items.map((v,index)=>({...v,index,labelY:Math.max(top,Math.min(bottom,v.y))})).sort((a,b)=>a.y-b.y||a.index-b.index);
 for(let i=1;i<sorted.length;i++)sorted[i].labelY=Math.max(sorted[i].labelY,sorted[i-1].labelY+gap);
 sorted.at(-1)!.labelY=Math.min(bottom,sorted.at(-1)!.labelY);
 for(let i=sorted.length-2;i>=0;i--)sorted[i].labelY=Math.min(sorted[i].labelY,sorted[i+1].labelY-gap);
 return sorted;
}
/** Actual SVG glyph measurements, 5px between plot/axis and 5px outer padding. */
export function intradayAxisReserve(widths:number[]){return Math.max(32,Math.ceil(Math.max(0,...widths.filter(Number.isFinite)))+10);}
