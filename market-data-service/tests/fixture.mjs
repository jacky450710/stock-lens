export const date='2026-10-14';
export const fields=['證券代號','證券名稱','成交股數','成交金額','開盤價','最高價','最低價','收盤價','漲跌(+/-)','漲跌價差'];
export function fixture(count=63) {
  return {stat:'OK',date:date.replaceAll('-',''),tables:[{fields,data:Array.from({length:count},(_,i)=>[String(1000+i),`本地測試${i}`,String(10000+i),String(1000000+i),100,103,99,102,'+',2])}]};
}
