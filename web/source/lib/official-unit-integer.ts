/** Exact decimal official shares/NTD conversion. Never round accumulated floats. */
export function officialIntegerUnits(value:unknown,scale:1|1000){
 const text=String(value??'').trim();if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text))throw Error('OFFICIAL_HISTORY_UNITS_INVALID');
 const [whole,fraction='']=text.replaceAll(',','').split('.'),digits=scale===1000?3:0;
 if(fraction.slice(digits).replaceAll('0',''))throw Error('OFFICIAL_HISTORY_UNIT_PRECISION_INVALID');
 const integer=BigInt(whole)*BigInt(scale)+BigInt((fraction.slice(0,digits).padEnd(digits,'0'))||'0');
 if(integer>BigInt(Number.MAX_SAFE_INTEGER))throw Error('OFFICIAL_HISTORY_UNIT_RANGE_INVALID');return Number(integer);
}
