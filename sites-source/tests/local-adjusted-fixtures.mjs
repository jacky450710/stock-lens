import {readFileSync} from 'node:fs';
import {bundle} from './market-product-fixtures.mjs';
export const defs=[['exRight/TWT49U','資料日期','股票代號','除權息前收盤價','除權息參考價'],['reducation/TWTAUU','恢復買賣日期','股票代號','停止買賣前收盤價格','恢復買賣參考價'],['split/TWTCAU','恢復買賣日期','ETF代號','停止買賣前收盤價格','恢復買賣參考價'],['change/TWTB8U','恢復買賣日期','股票代號','停止買賣前收盤價格','恢復買賣參考價']];
export const datasets=['TaiwanStockDividendResult','TaiwanStockCapitalReductionReferencePrice','TaiwanStockSplitPrice','TaiwanStockParValueChange'];
export function captured(id){
 if(id==='6488')return {...JSON.parse(readFileSync('tests/fixtures/phase3/6488.json')),rawPriceBasis:'native'};
 const f=JSON.parse(readFileSync('tests/fixtures/adjusted-k/'+id+'.json'));return {...f,id,market:'上市',rawPriceBasis:'native',fetchedAt:'captured-native'};
}
export function events(f){return f.actions||f.events.map(e=>({date:e.date,beforePrice:e.before_price??e.ClosingPriceonTheLastTradingDay,afterPrice:e.after_price??e.PostReductionReferencePrice,factor:(e.after_price??e.PostReductionReferencePrice)/(e.before_price??e.ClosingPriceonTheLastTradingDay),source:f.dataset}));}
export async function environment(t,f,options={}){
 globalThis.productEnv={};globalThis.productWrites=0;globalThis.productJobLease=false;globalThis.productDB=new Map(f?[['stock:'+f.id,{data:structuredClone(f),updatedAt:Date.now()}]]:[]);
 t.mock.method(console,'error',()=>{});const calls=[];
 t.mock.method(globalThis,'fetch',async input=>{
  const u=new URL(input),dataset=u.searchParams.get('dataset');calls.push(u);
  if(options.failAll)return Response.json({error:'blocked'},{status:503});
  if(dataset){
   if(dataset==='TaiwanStockPrice')return Response.json({status:200,data:f.bars.map(b=>({stock_id:f.id,date:b.date,open:b.open,max:b.high,min:b.low,close:b.close,Trading_Volume:b.volume,Trading_money:b.turnoverValue}))});
   if(!datasets.includes(dataset)||dataset===options.failFamily)return Response.json({error:'external adjusted prices unavailable'},{status:503});
   const rows=options.rows?.[dataset]??(f.dataset?dataset===f.dataset?f.events:[]:dataset===datasets[0]?events(f).map(a=>({stock_id:f.id,date:a.date,before_price:a.beforePrice,after_price:a.afterPrice})):[]);
   return Response.json({status:200,data:rows.filter(r=>r.date>=(u.searchParams.get('start_date')||'0000'))});
  }
  const index=defs.findIndex(d=>u.pathname.endsWith(d[0]));
  if(options.official&&index>=0&&options.failOfficial!==index){const d=defs[index],start=u.searchParams.get('startDate'),end=u.searchParams.get('endDate');const a=index===(f.dataset?datasets.indexOf(f.dataset):0)?events(f):[];return Response.json({stat:'OK',fields:d.slice(1),data:a.filter(a=>a.date.replaceAll('-','')>=start&&a.date.replaceAll('-','')<=end).map(a=>[a.date,f.id,a.beforePrice,a.afterPrice])});}
  return Response.json({error:'official unavailable'},{status:503});
 });
 const route=await bundle('app/api/stock/route.ts');
 const get=async(mode='adjusted',tf='day')=>{const r=await route.GET(new Request('http://test/api/stock?history=1&id='+f.id+'&priceMode='+mode+'&timeframe='+tf));return r.json()};
 return {route,calls,get,prepare:(force=false)=>route.prepareTechnicalHistory(f.id,force)};
}
