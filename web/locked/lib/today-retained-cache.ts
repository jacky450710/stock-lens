import {screenDisk} from './nas-analytics-disk';
import {validDate} from './data-integrity';
import type {TodaySnapshot,TodayStock} from './today-dashboard-model';
const KEY='settled-dashboard',MAX=3000000,AGE=7*86400000;
type Cached={snapshot:TodaySnapshot;stocks:TodayStock[]};
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(n=>n.toString(16).padStart(2,'0')).join('');
export async function retainDashboard(snapshot:TodaySnapshot,stocks:TodayStock[],memberSymbols:Set<string>){
 const reduced=stocks.map(s=>({...s,days:s.days.slice(memberSymbols.has(s.symbol)?-25:-10)})),payload=JSON.stringify({snapshot,stocks:reduced});if(payload.length>MAX)return;
 await screenDisk(JSON.stringify({version:1,at:Date.now(),sha256:await hash(payload),payload}),KEY);
}
export async function retainedDashboard():Promise<Cached|null>{
 try{const text=await screenDisk<string>(undefined,KEY);if(typeof text!=='string'||!text||text.length>MAX+500)return null;const envelope=JSON.parse(text);if(envelope.version!==1||!Number.isFinite(envelope.at)||Date.now()-envelope.at>AGE||envelope.at>Date.now()+60000||typeof envelope.payload!=='string'||await hash(envelope.payload)!==envelope.sha256)return null;const value=JSON.parse(envelope.payload) as Cached,s=value.snapshot;
 if(!s||!/^\d{4}-\d{2}-\d{2}$/.test(s.date)||!s.generationId||!Array.isArray(s.quotes)||s.quotes.length>5000||!Array.isArray(s.sectors)||s.sectors.length>250||!Array.isArray(s.calendar)||s.calendar.length>60||!Array.isArray(value.stocks)||value.stocks.length>5000)return null;
 for(const stock of value.stocks)if(!/^\d{4,6}$/.test(stock.symbol)||!['TWSE','TPEx'].includes(stock.market)||!Array.isArray(stock.days)||stock.days.length>25||stock.days.some(d=>!validDate(d.date)||!['foreign','trust','dealer','total'].every(k=>Number.isSafeInteger(d[k as keyof typeof d]))||d.foreign+d.trust+d.dealer!==d.total))return null;
 return value;
 }catch{return null;}
}
