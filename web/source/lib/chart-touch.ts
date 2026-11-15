/** Browser keeps vertical scrolling; horizontal intent locks for the gesture. */
export function chartGestureAxis(dx:number,dy:number,axis:'pending'|'horizontal'|'vertical'='pending'){
 if(axis!=='pending')return axis;
 if(Math.max(Math.abs(dx),Math.abs(dy))<4)return 'pending';
 if(Math.abs(dx)>Math.abs(dy)*1.15)return 'horizontal';
 if(Math.abs(dy)>Math.abs(dx)*1.15)return 'vertical';
 return 'pending';
}
export function initialCandleCount(total:number,count:number,mobile:boolean,daily:boolean){return Math.min(total,mobile&&daily?Math.min(count,32):count);}
