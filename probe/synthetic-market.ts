/** Explicit synthetic data for the PRIVATE database-free application. */
import fixture from '../preview/fixture.json';
const names:Record<string,string>={'2330':'台積電','2454':'聯發科','3017':'奇鋐','3324':'雙鴻','2383':'台光電','2317':'鴻海','0050':'元大台灣50'};
export const disclosure='合成測試行情・非真實市場資料・會員／資料庫未啟用';
export const demoStocks=Object.entries(names).map(([symbol,name],i)=>({symbol,name,market:symbol==='3324'?'TPEx':'TWSE',turnoverValue:(8-i)*1e9,changePercent:i%2?-1.2:2.3,tradeDate:'2026-10-06',dataDate:'2026-10-06',validated:true,source:disclosure,classificationConfidence:'high'}));
function clean(value:any,symbol:string):any{
 if(Array.isArray(value))return value.map(v=>clean(v,symbol));
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,v])=>[key,['source','sourceName','provider'].includes(key)?disclosure:clean(v,symbol)]));
 if(value==='2330')return symbol;
 if(typeof value==='string'&&/^https?:/.test(value))return '';
 return value;
}
export function demoStock(symbol:string):any{return {...clean(fixture.data,symbol),id:symbol,name:names[symbol],previewOnly:true,previewDisclosure:disclosure,needsRevalidation:false,needsInstitutionalRefresh:false,priceDataDate:'2026-10-06',checkedAt:'2026-10-06T06:00:00Z',fetchedAt:'2026-10-06T06:00:00Z'};}
export function demoIntraday(symbol:string){
 const bars:any[]=[];for(let ago=26;ago>=0;ago--){const date=new Date(Date.parse('2026-10-06T00:00:00Z')-ago*86400000);if([0,6].includes(date.getUTCDay()))continue;
  const day=date.toISOString().slice(0,10);for(let h=9;h<=13;h++){const startTime=new Date(day+'T'+h.toString().padStart(2,'0')+':00:00+08:00').toISOString(),close=124.6+Math.sin(bars.length/5)*.2;
   bars.push({symbol,date:startTime,startTime,endTime:new Date(Date.parse(startTime)+(h===13?30:60)*60000).toISOString(),tradeDate:day,timezone:'Asia/Taipei',source:disclosure,open:close-.02,high:close+.3,low:close-.3,close,volume:100000,provisional:false,completeness:'complete',inputCount:h===13?6:12,expectedCount:h===13?6:12});
  }
 }
 return {symbol,market:symbol==='3324'?'上櫃':'上市',timezone:'Asia/Taipei',intervalMinutes:5,source:disclosure,fetchedAt:'2026-10-06T06:00:00Z',dataDate:'2026-10-06',validation:{valid:true,complete:true},bars,previewOnly:true,previewDisclosure:disclosure};
}
export async function syntheticFetch(input:RequestInfo|URL,options:RequestInit={}):Promise<Response>{
 const raw=typeof input==='string'?input:input instanceof URL?input.href:input.url;
 const url=new URL(raw,'https://probe.synthetic.invalid');
 if(url.origin!=='https://probe.synthetic.invalid'&&(typeof location==='undefined'||url.origin!==location.origin))throw Error('PROBE_EXTERNAL_NETWORK_DISABLED');
 const symbol=url.searchParams.get('id')||'2330',method=options.method||(typeof input==='object'&&'method' in input?input.method:'GET');
 if(!names[symbol])return Response.json({error:'僅提供清單內的合成測試股票'},{status:404});
 if(!['GET','POST'].includes(method))return Response.json({error:'測試操作未啟用'},{status:503});
 let body:any;switch(url.pathname){
  case '/api/mode':body={mode:'unauthorized',syntheticOnly:true};break;
  case '/api/market-heatmap':body={stocks:demoStocks,count:demoStocks.length,source:disclosure,universeVersion:'synthetic-probe',marketCoverage:{TWSE:{completeness:'complete'},TPEx:{completeness:'complete'}}};break;
  case '/api/search':body={stocks:demoStocks.map(s=>({id:s.symbol,name:s.name,market:s.market}))};break;
  case '/api/stock':if(url.searchParams.get('history')==='1'){const stock=demoStock(symbol);body={raw:stock.bars,adjusted:stock.adjustedBars,adjustmentStatus:'VALIDATED',adjustmentVersion:stock.adjustmentVersion};}else body=demoStock(symbol);break;
  case '/api/stock-summary':body=demoStock(symbol);break;
  case '/api/intraday':body=demoIntraday(symbol);break;
  case '/api/quote':{const bar=demoStock(symbol).bars.at(-1);body={...bar,id:symbol,symbol,price:bar.close,canonical:true,tradeDate:bar.date,market:'上市',source:disclosure};break;}
  case '/api/peer-pe':body=clean(fixture.peer,symbol);break;
  case '/api/stock-news':body=demoStock(symbol).newsSnapshot||{news:[]};break;
  default:return Response.json({error:'合成測試未啟用此服務',syntheticOnly:true},{status:503});
 }
 return Response.json(body,{headers:{'Cache-Control':'no-store'}});
}
