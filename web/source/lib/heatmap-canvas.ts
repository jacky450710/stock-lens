import {stockPriceLimit,priceLimitLabel} from './stock-price-limit';
import type {heatmapLayout} from './heatmap-layout';
import {fitHeatmapLabel,type TileText} from './heatmap-labels';
const labelsByLayout = new WeakMap<object,WeakMap<object,Map<string,TileText>>>();
export const heatmapTone=(v:number|null)=>v===null?'unknown':v<=-5?'down-5':v<=-3?'down-3':v<0?'down-1':v===0?'flat':v<3?'up-1':v<5?'up-3':'up-5';
export const heatmapChangeLabel=(v:number|null)=>v===null?'前收未驗證':(v>0?'+':'')+v.toFixed(2)+'%';
export function heatmapAmount(v:number){return v>=1e8?(v/1e8).toLocaleString('zh-TW',{maximumFractionDigits:v>=1e10?0:2})+'億':v>=1e4?(v/1e4).toLocaleString('zh-TW',{maximumFractionDigits:2})+'萬':v.toLocaleString('zh-TW',{maximumFractionDigits:0})+'元';}
type Layout=ReturnType<typeof heatmapLayout>;
export function heatmapHit(layout:Layout,x:number,y:number){for(const group of layout.groups)if(x>=group.x&&x<=group.x+group.width&&y>=group.y&&y<=group.y+group.height)return group.tiles.find(r=>x>=r.x&&x<=r.x+r.width&&y>=r.y&&y<=r.y+r.height)?.item||null;return null;}
function fitted(ctx:CanvasRenderingContext2D,text:string,width:number){if(ctx.measureText(text).width<=width)return text;let s=text;while(s.length&&ctx.measureText(s+'…').width>width)s=s.slice(0,-1);return s.trim().length>=2?s.trim()+'…':'';}
export function drawHeatmap(ctx:CanvasRenderingContext2D,layout:Layout,palette:Record<string,string>,selected:string|null){
 ctx.textBaseline='top';
 for(const group of layout.groups){
  ctx.fillStyle=palette.card;ctx.fillRect(group.x,group.y,group.width,group.height);
  if(group.width>=48&&group.header>=12){
   const size=group.header>=20?13:10;
   ctx.fillStyle=palette.text;ctx.font=`600 ${size}px system-ui, sans-serif`;
   ctx.fillText(fitted(ctx,group.item.name+' · '+group.item.stocks.length+'檔',group.width-8),group.x+4,group.y+(group.header-size)/2);
  }
  for(const r of group.tiles){
   const limit=stockPriceLimit(r.item),tone=heatmapTone(r.item.changePercent);ctx.fillStyle=limit==='up'?'#ce1732':limit==='down'?'#087d56':palette[tone];ctx.fillRect(r.x,r.y,r.width,r.height);
   ctx.strokeStyle=limit==='up'?'#ff667a':limit==='down'?'#36dd9a':palette.line;ctx.lineWidth=limit?3:.5;ctx.strokeRect(r.x+.25,r.y+.25,Math.max(0,r.width-.5),Math.max(0,r.height-.5));
   let contexts=labelsByLayout.get(layout);if(!contexts)labelsByLayout.set(layout,contexts=new WeakMap());
   let texts=contexts.get(ctx);if(!texts)contexts.set(ctx,texts=new Map());
   let text=texts.get(r.item.symbol);if(!text){text=fitHeatmapLabel(ctx,r,{...r.item,limitLabel:priceLimitLabel(limit)},heatmapAmount);texts.set(r.item.symbol,text);}
   if(!text.labels.length)continue;
   ctx.save();ctx.beginPath();ctx.rect(r.x+1,r.y+1,Math.max(0,r.width-2),Math.max(0,r.height-2));ctx.clip();
   ctx.fillStyle=limit?'#ffffff':['up-1','down-1','down-3','flat'].includes(tone)?palette.softText:palette.strongText;
   for(const label of text.labels){ctx.font=`${label.weight} ${label.size}px system-ui, sans-serif`;ctx.fillText(label.text,r.x+label.x,r.y+label.y);}
   ctx.restore();
  }
  if(selected){const r=group.tiles.find(r=>r.item.symbol===selected);if(r){ctx.strokeStyle=palette.accent;ctx.lineWidth=3;ctx.strokeRect(r.x+1.5,r.y+1.5,Math.max(0,r.width-3),Math.max(0,r.height-3));}}
 }
}
