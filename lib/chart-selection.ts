export function selectedBarIndex(length:number,count:number,hovered:number|null){
 if(length<=0)return -1;
 const offset=Math.max(0,length-Math.max(1,count));
 return hovered===null?length-1:Math.max(offset,Math.min(length-1,Math.floor(hovered)));
}
