import {validDailyBar} from './canonical-daily';
import type {Bar} from './analysis';
export function validHistoryTail(rows:Bar[]){
 const traded=rows.filter(b=>!(b.volume===0&&[b.open,b.high,b.low,b.close].every(p=>p===0)));
 const invalid=traded.filter(b=>!validDailyBar(b)),lastInvalid=invalid.map(b=>b.date).sort().at(-1);
 // Preserve a continuous validated tail; never bridge a malformed trading bar.
 return {bars:traded.filter(b=>(!lastInvalid||b.date>lastInvalid)&&validDailyBar(b)),invalidDates:invalid.map(b=>b.date)};
}
