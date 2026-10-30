/** Test-only isolated SQLite seeding. Never calls or enables an application Writer. */
export function seedInstitutional(db,symbol,market,days,dates,{calendarVerified=true}={}){
 const code=market==='上櫃'?'TPEx':'TWSE';
 const insert=db.prepare('INSERT OR REPLACE INTO institutional_daily_history (symbol,market,trade_date,"foreign",investment_trust,dealer,total_institutional,source,updated_at) VALUES (?,?,?,?,?,?,?,?,?)');
 for(const day of days)insert.run(symbol,code,day.date,day.foreign,day.trust,day.dealer,day.total,day.source||'synthetic isolated fixture',Date.now());
 seedSnapshot(db,`institutional-calendar:${code}:${symbol}`,{symbol,market:code,dates,calendarVerified,unit:'shares',source:'synthetic isolated fixture'},dates.at(-1));
}
export function seedSnapshot(db,key,data,date){db.prepare('INSERT OR REPLACE INTO data_snapshots (key,payload,data_date,updated_at) VALUES (?,?,?,?)').run(key,JSON.stringify(data),date,Date.now());}
export const mutations=db=>db.prepare('SELECT total_changes() n').get().n;
