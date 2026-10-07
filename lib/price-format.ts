/** TWSE/TPEx stock ticks; ETFs use a finer quotation grid. Presentation never drops a meaningful second decimal. */
export function quoteTick(price:number,symbol=''){if(/^0\d{3,5}$/.test(symbol))return price<50?.01:.05;return price<10?.01:price<50?.05:price<100?.1:price<500?.5:price<1000?1:5;}
export function formatPrice(value:unknown,symbol=''){
 if(value===null||value===undefined||typeof value==='string'&&value.trim()==='' )return '—';const n=Number(value);if(!Number.isFinite(n))return '—';
 const tick=quoteTick(Math.abs(n),symbol),gridDecimals=tick<.1?2:tick<1?1:0,meaningfulSecond=Math.abs(n*10-Math.round(n*10))>1e-7;
 return n.toLocaleString('zh-TW',{minimumFractionDigits:0,maximumFractionDigits:Math.max(gridDecimals,meaningfulSecond?2:Number.isInteger(n)?0:1)});
}
export function formatVolume(value:unknown){return typeof value==='number'&&Number.isFinite(value)?value.toLocaleString('zh-TW',{maximumFractionDigits:0,minimumFractionDigits:0}):'—';}

/** Public shared formatter name; existing consumers keep the same precision implementation. */
export const priceFormatter=formatPrice;
