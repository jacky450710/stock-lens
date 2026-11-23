import type {analyze,Bar} from '@/lib/analysis';

type Signal={name:string;result:string;basis:string;tone:'up'|'down'|'neutral'};
export function RecentSignals({analysis,bars}:{analysis:ReturnType<typeof analyze>|null;bars:Bar[]}){
 const rows:Signal[]=[];
 const close=bars.at(-1)?.close,ma=analysis?.m20.at(-1);
 if(close!=null&&ma!=null){
  rows.push({name:'MA20 位置',result:close>ma?'站上 MA20':close<ma?'低於 MA20':'位於 MA20',
   tone:close>ma?'up':close<ma?'down':'neutral',basis:`最新收盤 ${close.toLocaleString('zh-TW')}，20 根均價 ${ma.toLocaleString('zh-TW',{maximumFractionDigits:2})}。`});
 }
 const structure=analysis?.structure;
 if(structure?.label)rows.push({name:'技術結構',result:structure.label,basis:structure.advice,
  tone:/突破|上升/.test(structure.label)?'up':/跌破|下降/.test(structure.label)?'down':'neutral'});
 const ratio=analysis?.vr;
 if(bars.length>=21&&ratio!=null&&bars.slice(-21,-1).some(b=>b.volume>0)){
  const change=(close??0)-bars[bars.length-2].close,expanded=ratio>1.5;
  rows.push({name:'量價關係',result:expanded?(change>0?'放量上漲':change<0?'放量下跌':'放量持平'):ratio<0.7?'量能收斂':'量能平穩',
   tone:expanded&&change!==0?(change>0?'up':'down'):'neutral',basis:`本根成交量為前 20 根平均的 ${ratio.toFixed(2)} 倍。`});
 }
 return rows.length?<ul className="recent-signals">{rows.map(row=><li key={row.name}>
  <div><strong>{row.name}</strong><span data-tone={row.tone}>{row.result}</span></div><p>{row.basis}</p>
 </li>)}</ul>:<p className="pad">累積足夠 K 棒後顯示近期訊號。</p>;
}
