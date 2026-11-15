import type {Bar} from './analysis';
import type {Timeframe} from './timeframes';
export const CHART_RANGES:Record<Timeframe,{label:string;months:number|null}[]>={
 day:[{label:'3個月',months:3},{label:'6個月',months:6},{label:'1年',months:12}],
 week:[{label:'1年',months:12},{label:'3年',months:36},{label:'5年',months:60}],
 month:[{label:'5年',months:60},{label:'10年',months:120},{label:'全部',months:null}]
};
export function visibleBarCount(bars:Bar[],months:number|null){
 if(!bars.length)return 0;if(months===null)return bars.length;
 const [y,m,d]=bars.at(-1)!.date.split('-').map(Number),cutoff=new Date(Date.UTC(y,m-1-months,1));
 const lastDay=new Date(Date.UTC(cutoff.getUTCFullYear(),cutoff.getUTCMonth()+1,0)).getUTCDate();cutoff.setUTCDate(Math.min(d,lastDay));
 const date=cutoff.toISOString().slice(0,10);return bars.filter(b=>b.date>=date).length;
}
