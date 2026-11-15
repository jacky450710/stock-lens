/** 914 observation: sums positive/negative DAILY NET shares, never gross purchase/sale volumes. */
export function institutionalNetRatio(values:number[],complete:boolean){
 if(!complete)return null;
 if(values.some(v=>!Number.isSafeInteger(v)))throw Error('INSTITUTIONAL_SHARE_UNIT_INVALID');
 const netBuyShares=values.reduce((sum,v)=>sum+Math.max(v,0),0);
 const netSellShares=values.reduce((sum,v)=>sum+Math.max(-v,0),0);
 if(!Number.isSafeInteger(netBuyShares)||!Number.isSafeInteger(netSellShares))throw Error('INSTITUTIONAL_SHARE_UNIT_INVALID');
 const ratio=netSellShares>0?netBuyShares/netSellShares:null;
 return {basis:'daily-net-shares' as const,netBuyShares,netSellShares,ratio,meetsThreshold:ratio===null?null:ratio>=2,reason:netSellShares===0?'NO_NET_SELL_OBSERVATIONS':null};
}
