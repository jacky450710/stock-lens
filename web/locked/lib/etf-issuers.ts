import {decodeNuxtLiterals} from './etf-nuxt-literals';
import {sourceEvidence,jsonEvidence,htmlEvidence,captureIssuerAssets} from './etf-source-evidence';
import {EtfMaster,FullHoldings,Holding,taipeiToday,validateHoldings} from './etf-model';
import {xlsxRows} from './etf-spreadsheet';
export const ETF_ADAPTER_VERSION=15;
export type SourceAttempt={adapter:string;source:string;stage:'mapping'|'http'|'parse'|'validation'|'published';status:'success'|'failed';httpStatus:number|null;reason:string|null;dataDate:string|null;count:number|null;requestedDate?:string;officialPage?:string;resolvedFundId?:string;responseEvidence?:string};
export async function issuerHtml(response:Response){
 const bytes=await response.arrayBuffer(),prefix=new TextDecoder().decode(bytes.slice(0,4096));
 const charset=(response.headers.get('Content-Type')+' '+prefix).match(/charset\s*=\s*["']?([a-z0-9_-]+)/i)?.[1]||'utf-8';
 return new TextDecoder(charset).decode(bytes);
}
const p=(s:string)=>s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
const num=(v:unknown)=>v==null||String(v).trim()===''?NaN:Number(String(v).replace(/[,％%\s]/g,''));
export function disclosureDate(v:unknown):string|null{
 if(typeof v!=='string')return null;const epoch=v.match(/^\/Date\((-?\d+)[^)]*\)\/$/);if(epoch){const n=+epoch[1];return n>0?disclosureDate(new Date(n).toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'})):null}
 const m=v.match(/^(\d{3,4})[\/-](\d{1,2})[\/-](\d{1,2})(?:T|\s|$)/);if(!m)return null;const y=+m[1]<1911?+m[1]+1911:+m[1],d=`${y}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
 return Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d&&d<=taipeiToday()?d:null;
}
export function holdingSymbol(v:unknown){const s=String(v??'').trim().toUpperCase();if(/^[A-Z0-9][A-Z0-9.\-]{0,19}$/.test(s))return s;const m=s.match(/^([A-Z0-9.\-]+)\s+(US|JP|KS|HK|CH|LN|GR|FP|SW)$/);if(m)return m[1]+'.'+m[2];throw Error('ETF_HOLDING_SYMBOL_UNRESOLVED')}
function report(fund:EtfMaster,adapter:string,source:string,date:unknown,rows:Holding[]):FullHoldings{
 const dataDate=disclosureDate(date);if(!dataDate)throw Error('ETF_DISCLOSURE_DATE_UNVERIFIED');
 const u=new URL(source);if(!['yuanta','fubon','morgan'].includes(adapter))u.searchParams.set('stockLensEtf',fund.etfCode);
 const fetchedAt=new Date().toISOString(),r:FullHoldings={etfCode:fund.etfCode,dataDate,source:u.toString(),officialSource:u.toString(),scope:'all-equity-holdings',coverageEvidence:'issuer-full-holdings-contract',issuerAdapter:adapter,...(adapter==='capital'?{dateEvidence:'pcf-asof-with-verified-stock-disclosure'}:{}),expectedCount:rows.length,reportedEquityWeight:null,rows:rows.map(x=>({...x,etfCode:fund.etfCode,etfName:fund.etfName,holdingSymbol:x.id,holdingName:x.name,disclosureDate:dataDate,source:u.toString(),fetchedAt,completeness:'complete'})),completeness:'complete',fetchedAt};
 // Taiwan 50 index funds publish 50 constituents; reject a marketing top-five excerpt.
 if(['0050','006208'].includes(fund.etfCode)&&rows.length!==50)throw Error('ETF_HOLDING_COUNT_MISMATCH');validateHoldings(r);return r;
}
export function normalizeIssuerJson(payload:any,fund:EtfMaster,adapter:string,source:string):FullHoldings{
 if(payload.etfCode&&payload.etfCode!==fund.etfCode)throw Error('ETF_REPORT_IDENTITY_UNVERIFIED');
 let date:unknown,rows:Holding[]=[];
 if(adapter==='yuanta'){
  const pcf=payload.PCF,weights=payload.FundWeights;if(pcf?.markcd!==fund.etfCode||!Array.isArray(weights?.StockWeights))throw Error('ETF_REPORT_IDENTITY_UNVERIFIED');
  const compact=String(pcf.trandate||'');date=/^\d{8}$/.test(compact)?compact.slice(0,4)+'-'+compact.slice(4,6)+'-'+compact.slice(6):null;
  const weightsDate=disclosureDate(weights.TradeDate||weights.trandate||weights.Date||weights.date||weights.DataDate);if(weightsDate&&weightsDate!==disclosureDate(date))throw Error('ETF_WEIGHTS_PCF_DATE_MISMATCH');
  rows=weights.StockWeights.map((x:any)=>({id:holdingSymbol(x.code),name:String(x.name||'').trim(),shares:num(x.qty),weight:num(x.weights)}));
  const declared=num(weights.Summary?.stkvalues)/num(weights.Summary?.fundsize)*100;if(!Number.isFinite(declared)||Math.abs(rows.reduce((sum,r)=>sum+r.weight,0)-declared)>0.5)throw Error('ETF_WEIGHT_SUM_MISMATCH');
 }else if(adapter==='ezmoney'){
  const stock=(payload.asset||[]).filter((x:any)=>x.AssetCode==='ST');if(stock.length!==1||!Array.isArray(stock[0].Details))throw Error('ETF_FULL_TABLE_MISSING');
  date=stock[0].Details[0]?.TranDate||payload.pcf?.[0]?.TranDate;
  rows=stock[0].Details.map((x:any)=>({id:holdingSymbol(x.DetailCode),name:String(x.DetailName||'').trim(),shares:num(x.Share),weight:num(x.NavRate)}));
  const actual=disclosureDate(date);if(stock[0].Details.some((x:any)=>x.TranDate&&disclosureDate(x.TranDate)!==actual))throw Error('ETF_REPORT_CROSS_DATE');
 }else if(adapter==='capital'){
  const data=payload.data;if(!Array.isArray(data?.stocks))throw Error('ETF_FULL_TABLE_MISSING');date=data.pcf?.date2;
  const asof=disclosureDate(date),disclosed=disclosureDate(data.stocks[0]?.date1);if(!asof||!disclosed||disclosed!==disclosureDate(data.pcf?.date1)||asof>disclosed||(Date.parse(disclosed)-Date.parse(asof))/86400000>10||data.stocks.some((x:any)=>disclosureDate(x.date1)!==disclosed))throw Error('ETF_REPORT_CROSS_DATE');
  rows=data.stocks.map((x:any)=>({id:holdingSymbol(x.stocNo),name:String(x.stocName||'').trim(),shares:num(x.share),weight:num(x.weight)}));
 }else if(adapter==='nomura'){
  const data=payload.Entries?.Data,tables=data?.Table||[],stocks=tables.filter((x:any)=>x.TableTitle==='股票');if(stocks.length!==1)throw Error('ETF_FULL_TABLE_MISSING');
  // SearchDate echoed from a request is NOT proof of the disclosed holdings date.
  date=data.DisclosureDate||data.DataDate||data.HoldingsDate||data.FundAsset?.NavDate||payload.Entries?.DisclosureDate;
  rows=(stocks[0].Rows||[]).map((x:any[])=>({id:holdingSymbol(x[0]),name:String(x[1]||'').trim(),shares:num(x[2]),weight:num(x[3])}));
 }else if(adapter==='cathay'){
  const body=payload.result;const items=Array.isArray(body)?body:body?.holdings;date=payload.disclosureDate||body?.disclosureDate||payload.holdingsDate;
  if(!Array.isArray(items))throw Error('ETF_FULL_TABLE_MISSING');rows=items.map((x:any)=>({id:holdingSymbol(x.stockCode),name:String(x.stockName||'').trim(),shares:num(x.volumn),weight:num(x.weights)}));
 }else throw Error('ETF_ISSUER_JSON_UNSUPPORTED');
 const result=report(fund,adapter,source,date,rows);if(adapter==='yuanta'){result.reportedEquityWeight=num(payload.FundWeights.Summary.stkvalues)/num(payload.FundWeights.Summary.fundsize)*100;validateHoldings(result);}if(adapter==='capital'){result.dateEvidence='pcf-asof-with-verified-stock-disclosure';result.disclosureDate=disclosureDate(payload.data.stocks[0].date1)!;result.rows=result.rows.map(r=>({...r,disclosureDate:result.disclosureDate}));}return result;
}
function tabularReport(tables:string[][][],fund:EtfMaster,adapter:string,source:string,actualDate:string|null){
 if(!actualDate)throw Error('ETF_DISCLOSURE_DATE_UNVERIFIED');
 for(const table of tables){const header=table.findIndex(row=>row.some(x=>/股票代號|股票代碼|證券代號|證券代碼|^代號$|^代碼$|ISIN|^Code$/i.test(x))&&row.some(x=>/股數|Shares|Quantity/i.test(x))&&row.some(x=>/權重|比重|投資比例|Weight/i.test(x)));if(header<0)continue;
  const h=table[header],id=h.findIndex(x=>/股票代號|股票代碼|證券代號|證券代碼|^代號$|^代碼$|ISIN|^Code$/i.test(x)),name=h.findIndex(x=>/股票名稱|證券名稱|^名稱$|Security Name|Holding|^Name$/i.test(x)),shares=h.findIndex(x=>/股數|Shares|Quantity/i.test(x)),weight=h.findIndex(x=>/權重|比重|投資比例|Weight/i.test(x));if(name<0)continue;
  const rows:Holding[]=[];for(const cells of table.slice(header+1)){
   if(adapter==='cathay'&&cells[id]?.trim()==='ETF'&&cells.filter(x=>x?.trim()).length===1)break;
   if(adapter==='cathay'&&cells[id]?.trim()==='ETF代號'&&cells[name]?.trim()==='ETF名稱'&&/股數/.test(cells[shares]||'')&&/權重/.test(cells[weight]||''))break;
   if(!cells[id]?.trim()||/合計|Total|現金|Cash|期貨|Future|債券|Bond/i.test(cells[id]+' '+(cells[name]||'')))continue;
   let symbol=cells[id].trim();if(symbol===h[id]?.trim())continue;if(/^TW[A-Z0-9]{10}$/.test(symbol)&&/^TW000\d{4}/.test(symbol))symbol=symbol.slice(5,9);
   let parsedSymbol:string;try{parsedSymbol=holdingSymbol(symbol)}catch{throw Error('ETF_HOLDING_SYMBOL_UNRESOLVED:'+JSON.stringify(cells).slice(0,260))}const holding={id:parsedSymbol,name:cells[name]?.trim()||'',shares:num(cells[shares]),weight:num(cells[weight])};if(adapter==='cathay'&&(!holding.name||!Number.isSafeInteger(holding.shares)||holding.shares<0||!Number.isFinite(holding.weight)||holding.weight<0||holding.weight>100))throw Error('ETF_HOLDING_INVALID:'+JSON.stringify({row:cells,parsed:holding}).slice(0,400));rows.push(holding);
  }return report(fund,adapter,source,actualDate,rows);
 }throw Error('ETF_FULL_TABLE_MISSING');
}
export function normalizeNuxtHoldings(html:string,fund:EtfMaster,source:string):FullHoldings{
 const encoded=html.match(/<script[^>]*id=["']__NUXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i)?.[1],nuxt2=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].find(m=>m[1].includes('window.__NUXT__'))?.[1];if(!encoded&&!nuxt2)return normalizeIssuerHtml(html,fund,'yuanta',source);
 if(!p(html).includes(fund.etfCode)&&!encoded?.includes(JSON.stringify(fund.etfCode))&&!nuxt2?.includes(JSON.stringify(fund.etfCode)))throw Error('ETF_REPORT_IDENTITY_UNVERIFIED');
 const raw=encoded?JSON.parse(encoded):null,cache=new Map<number,any>();
 function at(index:number,depth=0):any{if(depth>20||index<0||index>=raw.length)return null;if(cache.has(index))return cache.get(index);const v=raw[index];if(v===null||typeof v!=='object')return v;
  if(Array.isArray(v)&&typeof v[0]==='string'&&['Reactive','ShallowReactive','Ref','ShallowRef'].includes(v[0]))return at(v[1],depth+1);
  const out:any=Array.isArray(v)?[]:{};cache.set(index,out);for(const [k,x]of Object.entries(v))out[k]=typeof x==='number'?at(x,depth+1):x;return out}
 const data=nuxt2?decodeNuxtLiterals(nuxt2):Array.isArray(raw)?at(0):raw,seen=new Set<any>(),candidates:{date:string;rows:Holding[]}[]=[];
 function walk(v:any,depth=0){if(!v||typeof v!=='object'||seen.has(v)||depth>20)return;seen.add(v);
  const dates=Object.entries(v).filter(([k])=>/^(tradeDate|dataDate|holdingsDate|holdingDate|date|TradeDate|TRADE_DATE)$/i.test(k)).map(([,x])=>disclosureDate(x)).filter(Boolean);
  for(const [key,value]of Object.entries(v))if(Array.isArray(value)&&/stock|holding|equity|composition/i.test(key)&&value.length){
   if(new Set(dates).size!==1)continue;
   const rows=(value as any[]).map(x=>({id:holdingSymbol(x.stockCode??x.stockNo??x.code??x.StockNo??x.symbol??x.STK_CD??x.STOCK_CODE??''),name:String(x.stockName??x.name??x.Name??x.STK_NAME??x.STOCK_NAME??'').trim(),shares:num(x.shares??x.share??x.quantity??x.Share??x.stockQty??x.STK_QTY??x.SHARES),weight:num(x.weight??x.ratio??x.Weight??x.stockWeight??x.WEIGHT??x.WEIGHT_PERCENT)}));
   if(new Set(dates).size===1)candidates.push({date:dates[0]!,rows});
  }
  for(const x of Object.values(v))walk(x,depth+1)
 }walk(data);const full=candidates.find(x=>x.rows.length===(['0050','0056','00713'].includes(fund.etfCode)?50:x.rows.length));if(!full)throw Error('ETF_NUXT_FULL_REPORT_OR_DATE_MISSING');return report(fund,'yuanta',source,full.date,full.rows);
}
export function normalizeIssuerHtml(html:string,fund:EtfMaster,adapter:string,source:string){
 const text=p(html);if(!text.includes(fund.etfCode))throw Error('ETF_REPORT_IDENTITY_UNVERIFIED');
 if(/展開全部|載入更多|下一頁載入/.test(text))throw Error('ETF_FULL_TABLE_INCOMPLETE');
 const d=text.match(/(?:資料日期|持股日期|持股基準日)\s*[:：]?\s*(\d{3,4}[\/-]\d{1,2}[\/-]\d{1,2})/)?.[1];
 const tables=[...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].map(t=>[...t[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(row=>[...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c=>p(c[1]))));
 return tabularReport(tables,fund,adapter,source,disclosureDate(d));
}
export async function normalizeIssuerXlsx(bytes:ArrayBuffer,fund:EtfMaster,adapter:string,source:string,filename:string){
 const rows=await xlsxRows(bytes),text=rows.map(r=>r.join(' ')).join('\n');
 // PCF Valuation Date is frequently tomorrow; do not turn it into a guessed holdings date.
 const explicit=text.match(/(?:資料日期|持股日期|持股基準日|Holdings Date)\s*[:：]?\s*(\d{3,4}[\/-]\d{1,2}[\/-]\d{1,2})/)?.[1];
 const fileDate=adapter==='ab'?filename.match(/(\d{4}-\d{2}-\d{2})-Portfolio-Holding\.xlsx/i)?.[1]:null;
 const issuerDate=['fhtrust','cathay'].includes(adapter)?text.match(/(?:^|\n|\s)(?:日期|資料日期)\s*[:：]\s*(\d{3,4}[\/-]\d{1,2}[\/-]\d{1,2})/)?.[1]:null;
 const cathayDate=adapter==='cathay'?text.match(/(?:^|\n)(\d{4}[\/-]\d{1,2}[\/-]\d{1,2})\s*基金持股權重/)?.[1]:null;if(adapter==='cathay'&&!text.includes(fund.etfCode))throw Error('ETF_REPORT_IDENTITY_UNVERIFIED');
 return tabularReport([rows],fund,adapter,source,disclosureDate(explicit||issuerDate||cathayDate||fileDate));
}
type Adapter={id:string;issuer:RegExp;listing:string;format:'json'|'html'|'xlsx';ids?:Record<string,string>;page:(f:EtfMaster,id:string)=>string;endpoint:(f:EtfMaster,id:string,date?:string)=>string;body?:(id:string,date?:string)=>unknown;history:boolean};
export const issuerAdapters:Adapter[]=[
 {id:'yuanta',issuer:/元大/,listing:'https://www.yuantaetfs.com/product/all',format:'json',page:f=>'https://www.yuantaetfs.com/tradeInfo/pcf/'+f.etfCode,endpoint:(f,_id,date)=>'https://etfapi.yuantaetfs.com/ectranslation/api/bridge?'+new URLSearchParams({APIType:'ETFAPI',CompanyName:'YUANTAFUNDS',PageName:'/tradeInfo/pcf/'+f.etfCode,DeviceId:'null',FuncId:'PCF/Daily',AppName:'ETF',Device:'3',Platform:'ETF',ticker:f.etfCode,ndate:date?.replaceAll('-','')||''}),history:true},
 {id:'ezmoney',issuer:/統一/,listing:'https://www.ezmoney.com.tw/ETF',format:'json',ids:{'00981A':'49YTW','00403A':'63YTW','00988A':'61YTW'},page:(_,id)=>'https://www.ezmoney.com.tw/ETF/Fund/Info?fundCode='+id,endpoint:()=> 'https://www.ezmoney.com.tw/ETF/Transaction/GetPCF',body:(id,date)=>({fundCode:id,date:date?String(+date.slice(0,4)-1911)+'/'+date.slice(5).replace('-','/'):'',specificDate:!!date}),history:true},
 {id:'capital',issuer:/群益/,listing:'https://www.capitalfund.com.tw/etf/product',format:'json',ids:{'00919':'195','00982A':'399','00992A':'500'},page:(_,id)=>'https://www.capitalfund.com.tw/etf/product/detail/'+id+'/portfolio',endpoint:()=> 'https://www.capitalfund.com.tw/CFWeb/api/etf/buyback',body:(id,date)=>({fundId:id,...(date?{date}:{})}),history:true},
 {id:'fubon',issuer:/富邦/,listing:'https://websys.fsit.com.tw/FubonETF',format:'html',page:f=>'https://websys.fsit.com.tw/FubonETF/Fund/Assets.aspx?stkId='+f.etfCode,endpoint:(f,_id,date)=>date?'https://websys.fsit.com.tw/FubonETF/Trade/Assets.aspx?'+new URLSearchParams({stkId:f.etfCode,lan:'TW',ddate:date.replaceAll('-','/')}):'https://websys.fsit.com.tw/FubonETF/Fund/Assets.aspx?stkId='+f.etfCode,history:true},
 {id:'nomura',issuer:/野村/,listing:'https://www.nomurafunds.com.tw/ETFWEB',format:'json',page:f=>'https://www.nomurafunds.com.tw/ETFWEB/product-description?fundId='+f.etfCode,endpoint:()=> 'https://www.nomurafunds.com.tw/API/ETFAPI/api/Fund/GetFundAssets',body:(id,date)=>({FundID:id,SearchDate:date||taipeiToday()}),history:true},
 {id:'allianz',issuer:/安聯/,listing:'https://etf.allianzgi.com.tw',format:'html',ids:{'00984A':'E0001','00993A':'E0002'},page:(_,id)=>'https://etf.allianzgi.com.tw/etf-info/'+id+'?tab=4',endpoint:(_,id)=>'https://etf.allianzgi.com.tw/etf-info/'+id+'?tab=4',history:false},
 {id:'ctbc',issuer:/中信|中國信託/,listing:'https://www.ctbcinvestments.com/Etf',format:'html',ids:{'00995A':'00653201','00406A':'00682450'},page:(_,id)=>'https://www.ctbcinvestments.com/Etf/'+id+'/Combination',endpoint:(_,id)=>'https://www.ctbcinvestments.com/Etf/'+id+'/Combination',history:false},
 {id:'cathay',issuer:/國泰/,listing:'https://cwapi.cathaysite.com.tw/api/ETF/GetETFList',format:'xlsx',ids:{'00878':'CN','00400A':'EA'},page:(_,id)=>'https://www.cathaysite.com.tw/ETF/Detail?fundId='+id,endpoint:(_,id,date)=>'https://cwapi.cathaysite.com.tw/api/ETF/DownloadETFWeightExcel?FundCode='+id+'&SearchDate='+(date||taipeiToday())+'&status=1',history:true},
 {id:'fhtrust',issuer:/復華/,listing:'https://www.fhtrust.com.tw/ETF',format:'xlsx',ids:{'00929':'ETF21','00991A':'ETF23'},page:(_,id)=>'https://www.fhtrust.com.tw/ETF/etf_detail/'+id,endpoint:(_,id,date)=>'https://www.fhtrust.com.tw/api/assetsExcel/'+id+'/'+(date||taipeiToday()).replaceAll('-',''),history:true},
 {id:'morgan',issuer:/摩根/,listing:'https://am.jpmorgan.com/tw/zh/asset-management/twetf/products/',format:'xlsx',ids:{'00401A':'TW00000401A1'},page:(_,id)=>'https://am.jpmorgan.com/tw/zh/asset-management/twetf/products/jpmorgan-taiwan-taiwan-equity-high-income-active-etf-'+id.toLowerCase(),endpoint:(f,id)=>'https://am.jpmorgan.com/content/dam/jpm-am-aem/asiapacific/tw/zh/regulatory/etf-supplement/jpm_apac_tw_etf_pcf_updates_'+f.etfCode+'_'+id+'.xlsx',history:false},
 {id:'ab',issuer:/聯博/,listing:'https://www.abfunds.com.tw/zh-tw/etfs.html',format:'xlsx',ids:{'00404A':'TW00000404A5'},page:(_,id)=>'https://www.abfunds.com.tw/zh-tw/etfs/pcf.'+id+'.html',endpoint:(_,id)=>'https://webapi.alliancebernstein.com/v2/funds/tw/zh-tw/investor/'+id+'/xls?type=holdings&prec=2',history:false},
];
const discoveries=new Map<string,Promise<string>>();
async function resolveId(a:Adapter,f:EtfMaster){
 if(a.ids?.[f.etfCode])return a.ids[f.etfCode];if(['yuanta','fubon','nomura'].includes(a.id))return f.etfCode;
 const key=a.id+':'+f.etfCode;if(discoveries.has(key))return discoveries.get(key)!;
 const task=(async()=>{const r=await fetch(a.listing,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('ETF_MAPPING_HTTP_'+r.status);const html=await r.text();
  if(a.id==='cathay'){const body=JSON.parse(html),list=Array.isArray(body.result)?body.result:body.result?.data||body.data||[];const item=list.find((x:any)=>[x.stockCode,x.etfCode,x.tradeCode].includes(f.etfCode));if(item?.fundCode)return String(item.fundCode);throw Error('ETF_SOURCE_MAPPING_MISSING')}
  for(const m of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)){if(!m[0].includes(f.etfCode))continue;const u=new URL(m[1],a.listing);const id=a.id==='capital'?u.pathname.match(/\/detail\/(\d+)/)?.[1]:a.id==='ezmoney'?u.searchParams.get('fundCode'):a.id==='allianz'?u.pathname.match(/\/etf-info\/(E\d+)/)?.[1]:a.id==='ctbc'?u.pathname.match(/\/Etf\/(\d+)/i)?.[1]:a.id==='fhtrust'?(u.pathname.match(/(?:\/ETF\/|\/Fund\/)(ETF\d+)/i)?.[1]||u.searchParams.get('fundId')):null;if(id)return id}
  throw Error('ETF_SOURCE_MAPPING_MISSING');})();discoveries.set(key,task);task.catch(()=>discoveries.delete(key));return task;
}
export function etfSourceMapping(f:EtfMaster){const a=issuerAdapters.find(a=>a.issuer.test(f.issuer)),id=a?.ids?.[f.etfCode]||f.etfCode,resolved=!!a&&(!a.ids||!!a.ids[f.etfCode]);return {etfCode:f.etfCode,issuer:f.issuer,adapter:a?.id||null,officialPage:a?.ids&&!a.ids[f.etfCode]?a.listing:a?.page(f,id)||null,resolution:resolved?'known':'discovery-required',officialDownload:resolved&&a?.format==='xlsx'?a.endpoint(f,id):null,embeddedApi:resolved&&a?.format==='json'?a.endpoint(f,id):null,historicalRoute:resolved&&a?.history?a.endpoint(f,id,'{date}'):null,previousDisclosureRequired:true,secondary:['https://www.jojoradar.com/'+f.etfCode,'https://www.moneydj.com/ETF/X/Basic/Basic0007B.xdjhtm?etfid='+f.etfCode+'.TW']};}
async function boundedIssuerResponse(response:Response){const reader=response.body?.getReader();if(!reader)throw Error('ETF_SOURCE_BODY_EMPTY');const chunks:Uint8Array[]=[];let size=0;const deadline=Date.now()+3000;try{for(;;){let timer:any;const r:any=await Promise.race([reader.read(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('ETF_SOURCE_BODY_TIMEOUT')),Math.max(0,deadline-Date.now()));})]).finally(()=>clearTimeout(timer));if(r.done)break;size+=r.value.length;if(size>2000000)throw Error('ETF_SOURCE_BYTE_LIMIT');chunks.push(r.value);}}finally{await reader.cancel().catch(()=>{});}const bytes=new Uint8Array(size);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}return new Response(bytes,{status:response.status,headers:response.headers});}
export async function fetchIssuerReports(fund:EtfMaster,previousMissing:boolean,retained?:FullHoldings,options:{readOnly?:boolean;compare?:boolean}={}){
 const adapter=issuerAdapters.find(a=>a.issuer.test(fund.issuer)),attempts:SourceAttempt[]=[],reports:FullHoldings[]=[];
 if(!adapter)return {reports,attempts:[{adapter:'unmapped',source:fund.source,stage:'mapping' as const,status:'failed' as const,httpStatus:null,reason:'ETF_ISSUER_ADAPTER_MISSING',dataDate:null,count:null}]};
 const evidence=(...args:Parameters<typeof sourceEvidence>)=>options.readOnly?Promise.resolve():sourceEvidence(...args);
 if(options.readOnly&&etfSourceMapping(fund).resolution!=='known')return {reports,attempts:[{adapter:adapter.id,source:adapter.listing,stage:'mapping' as const,status:'failed' as const,httpStatus:null,reason:'ETF_READONLY_MAPPING_NOT_VERIFIED',dataDate:null,count:null}]};
 let id:string;try{id=await resolveId(adapter,fund)}catch(e){return {reports,attempts:[{adapter:adapter.id,source:adapter.listing,stage:'mapping' as const,status:'failed' as const,httpStatus:null,reason:e instanceof Error?e.message:'ETF_MAPPING_FAILURE',dataDate:null,count:null}]}}
 async function get(date?:string){const source=adapter!.endpoint(fund,id,date),attempt:SourceAttempt={adapter:adapter!.id,source,stage:'http',status:'failed',httpStatus:null,reason:null,dataDate:null,count:null,requestedDate:date,officialPage:adapter!.page(fund,id),resolvedFundId:id};attempts.push(attempt);try{
  const requestInit:RequestInit={method:adapter!.body?'POST':'GET',...(adapter!.body?{body:JSON.stringify(adapter!.body(id,date))}:{}),headers:{'User-Agent':'Mozilla/5.0 StockLens/2.0','Referer':adapter!.page(fund,id),...(adapter!.body?{'Content-Type':'application/json'}:{})},signal:AbortSignal.timeout(options.readOnly?3000:10000)};let response=await fetch(source,{...requestInit,...(options.readOnly||adapter!.id==='ezmoney'?{redirect:'manual' as const}:{})});
  if(!options.readOnly&&adapter!.id==='ezmoney'&&[302,307,308].includes(response.status)){const cookie=response.headers.get('set-cookie')?.split(';')[0],location=response.headers.get('location');if(cookie&&(!location||new URL(location,source).origin===new URL(source).origin))response=await fetch(source,{...requestInit,redirect:'manual',headers:{...requestInit.headers,Cookie:cookie,'X-Requested-With':'XMLHttpRequest'},signal:AbortSignal.timeout(options.readOnly?3000:10000)});}
  attempt.httpStatus=response.status;if(!response.ok)throw Error('ETF_SOURCE_HTTP_'+response.status);if(options.readOnly)response=await boundedIssuerResponse(response);attempt.stage='parse';
  let report:FullHoldings;
  if(adapter!.format==='json'){const payload=await response.json();const evidenceUrl=new URL(source);if(date)evidenceUrl.searchParams.set('stockLensRequestDate',date);await evidence(fund.etfCode,evidenceUrl.toString(),jsonEvidence(payload));if(options.readOnly&&date&&adapter!.id==='yuanta'&&!disclosureDate(payload.FundWeights?.TradeDate||payload.FundWeights?.trandate||payload.FundWeights?.Date||payload.FundWeights?.date||payload.FundWeights?.DataDate))throw Error('ETF_HISTORICAL_WEIGHTS_DATE_UNVERIFIED');report=normalizeIssuerJson(payload,fund,adapter!.id,source);}
  else if(adapter!.format==='html'){
   const html=await issuerHtml(response);if(adapter!.id==='yuanta'){!options.readOnly&&await captureIssuerAssets(fund.etfCode,source,html);try{const script=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].find(m=>m[1].includes('window.__NUXT__'))?.[1];if(script)await evidence(fund.etfCode,source,{hydration:jsonEvidence(decodeNuxtLiterals(script))});}catch(e){await evidence(fund.etfCode,source,{hydrationError:e instanceof Error?e.message:'invalid'});}}await evidence(fund.etfCode,source,htmlEvidence(html));try{report=adapter!.id==='yuanta'?normalizeNuxtHoldings(html,fund,source):normalizeIssuerHtml(html,fund,adapter!.id,source)}catch(original){
    // Only holdings/portfolio XLSX links actually published on this official page.
    const downloads=[...html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].filter(m=>/持股|投資組合|Portfolio|Holdings/i.test(p(m[2]))&&/\.xlsx(?:[?#]|$)/i.test(m[1])).map(m=>new URL(m[1],source)).filter(u=>u.protocol==='https:'&&u.hostname===new URL(source).hostname);
    if(options.readOnly||!downloads.length)throw original;
    let full:FullHoldings|undefined;for(const download of downloads.slice(0,2)){try{const file=await fetch(download,{headers:{Referer:source},signal:AbortSignal.timeout(options.readOnly?3000:10000)});if(!file.ok)throw Error('ETF_DOWNLOAD_HTTP_'+file.status);const parsed=await normalizeIssuerXlsx(await file.arrayBuffer(),fund,adapter!.id,source,file.headers.get('Content-Disposition')||'');parsed.officialSource=download.toString();if(!reports.some(r=>r.dataDate===parsed.dataDate))reports.push(parsed);full=parsed}catch(e){attempts.push({adapter:adapter!.id,source:download.toString(),stage:'parse',status:'failed',httpStatus:null,reason:e instanceof Error?e.message:'ETF_DOWNLOAD_FAILURE',dataDate:null,count:null})}}
    if(!full)throw original;report=full;
   }
  }
  else {const bytes=await response.arrayBuffer();const sheet=await xlsxRows(bytes);attempt.responseEvidence=JSON.stringify(sheet.slice(0,5)).slice(0,500);await evidence(fund.etfCode,source,{contentType:response.headers.get('content-type'),filePrefix:new TextDecoder().decode(bytes.slice(0,32)),spreadsheet:(await xlsxRows(bytes)).slice(0,16)});report=await normalizeIssuerXlsx(bytes,fund,adapter!.id,source,response.headers.get('Content-Disposition')||'');}
  attempt.stage='validation';validateHoldings(report);if(previousMissing&&date&&reports.length&&report.dataDate>=reports[0].dataDate)throw Error('ETF_HISTORICAL_DATE_NOT_EARLIER');attempt.status='success';attempt.dataDate=report.dataDate;attempt.count=report.rows.length;if(!reports.some(r=>r.dataDate===report.dataDate))reports.push(report);
 }catch(e){attempt.reason=e instanceof Error?e.message:'ETF_SOURCE_FAILURE'}}
 // Known trusted current is reused while the first historical pair is built, not refetched on each click.
 if(retained&&previousMissing){validateHoldings(retained);reports.push(retained)}else {await get();if(!options.readOnly&&!reports.length&&adapter.id==='nomura'){let prior=new Date(Date.now()-86400000);while([0,6].includes(prior.getUTCDay()))prior=new Date(prior.getTime()-86400000);await get(prior.toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}));}}
 if((!options.readOnly||options.compare)&&previousMissing&&adapter.history&&reports.length){
  const latest=reports[0].dataDate,dates:string[]=options.readOnly?[]:[latest];let previous=new Date(Date.parse(latest)-86400000);while([0,6].includes(previous.getUTCDay()))previous=new Date(previous.getTime()-86400000);dates.push(previous.toISOString().slice(0,10));
  for(const date of dates){if(reports.some(r=>r.dataDate<latest))break;await get(date);if(attempts.at(-1)?.httpStatus&&attempts.at(-1)!.httpStatus!>=300)break}
 }
 return {reports,attempts};
}
