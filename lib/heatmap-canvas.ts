import type {heatmapLayout} from './heatmap-layout';
export const heatmapTone=(v:number)=>v<=-5?'down-5':v<=-3?'down-3':v<0?'down-1':v===0?'flat':v<3?'up-1':v<5?'up-3':'up-5';
export function heatmapAmount(v:number){return v>=1e8?(v/1e8).toLocaleString('zh-TW',{maximumFractionDigits:v>=1e10?0:2})+'億':v>=1e4?(v/1e4).toLocaleString('zh-TW',{maximumFractionDigits:2})+'萬':v.toLocaleString('zh-TW',{maximumFractionDigits:0})+'元';}
type Layout=ReturnType<typeof heatmapLayout>;
export function heatmapHit(layout:Layout,x:number,y:number){for(const group of layout.groups)if(x>=group.x&&x<=group.x+group.width&&y>=group.y&&y<=group.y+group.height)return group.tiles.find(r=>x>=r.x&&x<=r.x+r.width&&y>=r.y&&y<=r.y+r.height)?.item||null;return null;}
function fitted(ctx:CanvasRenderingContext2D,text:string,width:number){if(ctx.measureText(text).width<=width)return text;let s=text;while(s.length&&ctx.measureText(s+'…').width>width)s=s.slice(0,-1);return s?s+'…':'';}
export function drawHeatmap(ctx:CanvasRenderingContext2D,layout:Layout,palette:Record<string,string>,selected:string|null){
 ctx.textBaseline='top';
 for(const group of layout.groups){
  ctx.fillStyle=palette.card;ctx.fillRect(group.x,group.y,group.width,group.height);
  if(group.width>100&&group.header>=22){ctx.fillStyle=palette.text;ctx.font='600 14px system-ui, sans-serif';ctx.fillText(fitted(ctx,group.item.name+' · '+group.item.stocks.length+'檔',group.width-12),group.x+6,group.y+5);}
  for(const r of group.tiles){
   const tone=heatmapTone(r.item.changePercent);ctx.fillStyle=palette[tone];ctx.fillRect(r.x,r.y,r.width,r.height);
   ctx.strokeStyle=palette.line;ctx.lineWidth=.5;ctx.strokeRect(r.x+.25,r.y+.25,Math.max(0,r.width-.5),Math.max(0,r.height-.5));
   if(r.width<30||r.height<20)continue;
   ctx.save();ctx.beginPath();ctx.rect(r.x+1,r.y+1,Math.max(0,r.width-2),Math.max(0,r.height-2));ctx.clip();
   ctx.fillStyle=['up-1','down-1','down-3','flat'].includes(tone)?palette.softText:palette.strongText;
   const size=r.width>=90?16:14;ctx.font='700 '+size+'px system-ui, sans-serif';
   const name=fitted(ctx,r.item.name,r.width-10),label=name.replace('…','').length>=2?name:r.item.symbol;
   if(ctx.measureText(label).width<=r.width-6)ctx.fillText(label,r.x+5,r.y+5);
   ctx.font='500 14px system-ui, sans-serif';
   if(label!==r.item.symbol&&r.height>=53&&r.width>=44)ctx.fillText(r.item.symbol,r.x+5,r.y+size+10);
   if(r.height>=94&&r.width>=100){ctx.fillText(heatmapAmount(r.item.turnoverValue),r.x+5,r.y+size+31);ctx.fillText((r.item.changePercent>0?'+':'')+r.item.changePercent.toFixed(2)+'%',r.x+5,r.y+size+51);}
   ctx.restore();
  }
  if(selected){const r=group.tiles.find(r=>r.item.symbol===selected);if(r){ctx.strokeStyle=palette.accent;ctx.lineWidth=3;ctx.strokeRect(r.x+1.5,r.y+1.5,Math.max(0,r.width-3),Math.max(0,r.height-3));}}
 }
}
