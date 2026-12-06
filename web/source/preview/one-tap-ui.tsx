// OFFLINE SYNTHETIC QA ONLY. Never forwards a request to a server.
import React from 'react';
import {createRoot} from 'react-dom/client';
import {StockHome} from '../components/stock/stock-home';
import {LockedGate} from '../components/member/member-portal';
import {PremiumThemeProvider} from './premium-theme';
import fixture from './fixture.json';
import {heatmapLayout} from '../lib/heatmap-layout';
import {prepareHeatmapUniverse,heatmapSelection} from '../lib/heatmap-universe';
const locked=false;
const names:Record<string,string>={'2330':'台積電','2454':'聯發科','3017':'奇鋐','3324':'雙鴻'};
const stocks=Object.entries(names).map(([symbol,name],i)=>({symbol,name,market:symbol==='3324'?'TPEx':'TWSE',turnoverValue:(4-i)*1e9,changePercent:i%2?-1.2:2.3,tradeDate:'2026-10-06',dataDate:'2026-10-06',validated:true,source:'本地合成預覽',classificationConfidence:'high'}));
const requests:any[]=[];(window as any).__previewRequests=requests;
(window as any).__previewTile=(symbol:string)=>{const canvas=document.querySelector('.heatmap-canvas canvas')!,r=canvas.getBoundingClientRect();const selection=heatmapSelection(prepareHeatmapUniverse(stocks),'all','all',100,null);const layout=heatmapLayout(selection.stocks,r.width,r.height,r.width<=760,false);const tile=layout.groups.flatMap(g=>g.tiles).find(t=>t.item.symbol===symbol)!;return {x:r.left+tile.x+tile.width/2,y:r.top+tile.y+tile.height/2};};
const scrolls:any[]=[];(window as any).__previewScrolls=scrolls;
const originalScroll=Element.prototype.scrollIntoView;Element.prototype.scrollIntoView=function(options){scrolls.push({id:this.id,options});originalScroll.call(this,options);};
window.fetch=async(input:any,options:any={})=>{
 const u=new URL(typeof input==='string'?input:input.url,'https://offline.invalid');
 const id=u.searchParams.get('id')||'2330';requests.push({path:u.pathname,id,method:options.method||'GET'});
 let body:any={rows:[],funds:[],news:[],sectors:[],status:'unavailable',dataDate:null},status=200;
 if(u.pathname==='/api/mode')body={mode:locked?'trial':'unlocked'};
 else if(u.pathname==='/api/member'){if((window as any).__previewDeny){status=401;body={error:'本地試用登入測試'}}else body={member:{id:'local-trial',email:'preview@example.test',role:'trial',status:'trial',quota:5,credits:5,used:0,remaining:5,canAnalyze:true},recent:[],locked:true};}
 else if(u.pathname==='/api/market-heatmap')body={stocks,count:stocks.length,source:'本地合成預覽資料',universeVersion:'local-only',marketCoverage:{TWSE:{completeness:'complete'},TPEx:{completeness:'complete'}}};
 else if(u.pathname==='/api/stock'||u.pathname==='/api/stock-summary'){body={...JSON.parse(JSON.stringify(fixture.data).replaceAll('2330',id)),id,name:names[id]||id,checkedAt:'2026-10-07T01:00:00Z',fetchedAt:'2026-10-07T01:00:00Z'};if(u.pathname==='/api/stock')await new Promise(r=>setTimeout(r,id==='2330'?250:50));}
 else if(u.pathname==='/api/peer-pe')body=fixture.peer;
 else if(u.pathname==='/api/quote'){const b=fixture.data.bars.at(-1)!;body={...b,id,symbol:id,price:b.close,canonical:true,tradeDate:b.date,market:'上市',source:'本地合成預覽'};}
 else if(u.pathname==='/api/intraday'){status=503;body={error:'本地預覽未連線分鐘來源，資料不可用。',bars:[]};}
 else if(u.pathname==='/api/stock-news')body=fixture.data.newsSnapshot||{news:[]};
 return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
};
createRoot(document.getElementById('root')!).render(<PremiumThemeProvider><aside style={{padding:12,fontSize:15,borderBottom:'1px solid var(--mm-border)',color:'var(--mm-secondary)'}}>離線合成資料預覽 · 非正式行情／會員 · {locked?'鎖版試用介面':'無鎖版'}<br/>點熱力圖方塊一次即可查看完整分析。分鐘來源不連線。</aside>{locked?<LockedGate><StockHome memberNavigation/></LockedGate>:<StockHome/>}</PremiumThemeProvider>);
