export type HeatmapStock={symbol:string;name:string;turnoverValue:number;changePercent:number;primarySector:string;theme:string;tags?:string[];classificationConfidence:string};
export type Rect<T>={item:T;x:number;y:number;width:number;height:number};
export function binaryTreemap<T>(items:{item:T;weight:number}[],x:number,y:number,width:number,height:number):Rect<T>[]{
 if(!items.length||width<=0||height<=0)return[];if(items.length===1)return[{item:items[0].item,x,y,width,height}];
 const total=items.reduce((s,v)=>s+v.weight,0);let sum=0,cut=1;for(let i=0;i<items.length-1;i++){sum+=items[i].weight;cut=i+1;if(sum>=total/2)break}
 const a=items.slice(0,cut),b=items.slice(cut),ratio=a.reduce((s,v)=>s+v.weight,0)/total;
 return width>=height?[...binaryTreemap(a,x,y,width*ratio,height),...binaryTreemap(b,x+width*ratio,y,width*(1-ratio),height)]:[...binaryTreemap(a,x,y,width,height*ratio),...binaryTreemap(b,x,y+height*ratio,width,height*(1-ratio))];
}
function squareTreemap<T>(items:{item:T;weight:number}[],x:number,y:number,width:number,height:number):Rect<T>[] {
 const total=items.reduce((s,v)=>s+v.weight,0);if(!total)return [];
 const queue=items.map(v=>({...v,area:v.weight/total*width*height})).sort((a,b)=>b.area-a.area),out:Rect<T>[]=[];
 while(queue.length){const side=Math.min(width,height),row=[queue.shift()!];const worst=(r:typeof row)=>{const sum=r.reduce((a,b)=>a+b.area,0),areas=r.map(v=>v.area);return Math.max(side*side*Math.max(...areas)/(sum*sum),sum*sum/(side*side*Math.min(...areas)))};
 while(queue.length&&worst([...row,queue[0]])<=worst(row))row.push(queue.shift()!);
 const area=row.reduce((s,v)=>s+v.area,0);if(width>=height){const rw=area/height;let ry=y;for(const v of row){const rh=v.area/rw;out.push({item:v.item,x,y:ry,width:rw,height:rh});ry+=rh}x+=rw;width-=rw}else{const rh=area/width;let rx=x;for(const v of row){const rw=v.area/rh;out.push({item:v.item,x:rx,y,width:rw,height:rh});rx+=rw}y+=rh;height-=rh}
 }return out;
}
export const heatmapTileThreshold=(mobile:boolean,marketTurnover:number)=>({minTileArea:mobile?3000:2800,minWidth:mobile?60:60,minHeight:mobile?50:50,minTurnoverShare:mobile?.0018:.0008,minTurnoverValue:mobile?350_000_000:180_000_000,marketTurnover});
export const sectorKey=(s:HeatmapStock)=>s.classificationConfidence.toLowerCase()==='low'?'其他／待分類':s.primarySector||'其他／待分類';
export function heatmapLayout(filtered:HeatmapStock[],width:number,height:number,mobile:boolean,expanded:boolean,limit:number|'all'=expanded?200:mobile?60:80,universe:HeatmapStock[]=filtered){
 const unique=[...new Map(filtered.map(s=>[String(s.symbol),s])).values()];
 const full=[...new Map(universe.map(s=>[String(s.symbol),s])).values()],totals=new Map<string,number>();for(const s of full)totals.set(sectorKey(s),(totals.get(sectorKey(s))||0)+s.turnoverValue);
 const marketTotal=full.reduce((a,s)=>a+s.turnoverValue,0);
 const sorted=[...unique].sort((a,b)=>b.turnoverValue-a.turnoverValue),chosen=limit==='all'?sorted:sorted.slice(0,limit);
 function layout(){const groups=new Map<string,HeatmapStock[]>();for(const s of chosen){const key=sectorKey(s);groups.set(key,[...(groups.get(key)||[]),s])}
 return squareTreemap([...groups].map(([name,stocks])=>({item:{name,stocks,total:totals.get(name)!},weight:stocks.reduce((a,s)=>a+s.turnoverValue,0)})),0,0,width,height).map(g=>{const header=g.height>=44?Math.min(28,Math.max(18,g.height*.12)):0;return {...g,header,tiles:squareTreemap(g.item.stocks.map(s=>({item:s,weight:s.turnoverValue})),g.x,g.y+header,g.width,g.height-header)}});}
 return {groups:layout(),marketTotal,sectorTotals:Object.fromEntries(totals),includedCount:unique.length,visibleCount:chosen.length};
}
export function tileTier(width:number,height:number,name:string){const fitsName=width>=Math.max(72,[...name].length*14+16);return fitsName&&height>=116?'large':fitsName&&height>=78?'medium':fitsName&&height>=43?'small':width>=52&&height>=28?'tiny':'none'}
