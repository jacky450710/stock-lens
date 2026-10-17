import {normalizeFugle60m} from '../../lib/fugle-60m';
import {hourlyIndicators} from '../../lib/cdp-resonance';

const MAX_BYTES=1024*1024, MAX_ROWS=1000;
const safeError=(e:unknown)=>e instanceof Error&&/^(?:FUGLE|INTRADAY)_[A-Z0-9_]+$/.test(e.message)?e.message:'LOCAL_VALIDATOR_ERROR';
type Issue={scope:string;code:string};

/** Actual existing engine, with no changes, new validator, padding or publication. */
export function validateFugleOffline(payload:any,now=new Date()){
 const rawBarCount=Array.isArray(payload?.data)?payload.data.length:null;
 const errors:Issue[]=[];
 let snapshot:ReturnType<typeof normalizeFugle60m>|null=null;
 try{snapshot=normalizeFugle60m(payload,'2330','上市',now);}catch(e){errors.push({scope:'整份資料',code:safeError(e)});}
 let individuallyCompletedRows=0;
 // Calling the same engine on ONE real row never manufactures other candles.
 // Its last minimum-history gate tells us whether all prior row gates passed.
 if(Array.isArray(payload?.data)&&payload.data.length<=MAX_ROWS){
  payload.data.forEach((row:any,index:number)=>{
   try{normalizeFugle60m({...payload,data:[row]},'2330','上市',now);individuallyCompletedRows++;}
   catch(e){const code=safeError(e);if(code==='FUGLE_INSUFFICIENT_DATA')individuallyCompletedRows++;
    else errors.push({scope:`第 ${index+1} 筆`,code});}
  });
 }
 const minimumOnly=errors.length===1&&errors[0].code==='FUGLE_INSUFFICIENT_DATA';
 const completedBarCount=snapshot?snapshot.bars.length:minimumOnly?rawBarCount:null;
 const ma60=snapshot?hourlyIndicators(snapshot.bars).ma.MA60.at(-1):null;
 let conversionMatches:number|null=null;
 if(snapshot){
  const raw=new Map<number,number>(payload.data.map((r:any)=>[Date.parse(r.date),Number(r.volume)]));
  conversionMatches=snapshot.bars.filter(b=>b.volume===raw.get(Date.parse(b.startTime))!*1000).length;
 }
 return {
  symbol:'2330',timeframe:'60',checkedAt:now.toISOString(),
  engineAccepted:!!snapshot,rawBarCount,completedBarCount,individuallyCompletedRows,
  firstTimestamp:snapshot?.bars[0]?.startTime??null,
  lastTimestamp:snapshot?.bars.at(-1)?.startTime??null,
  lastEndTime:snapshot?.bars.at(-1)?.endTime??null,
  conversionMatches,conversionRule:'existing_normalizer_input_times_1000',
  officialVolumeUnitVerified:false,
  ma60Finite:typeof ma60==='number'&&Number.isFinite(ma60),
  ma60:typeof ma60==='number'&&Number.isFinite(ma60)?ma60:null,
  errors,
  errorCoverage:'Existing engine is fail-fast. Whole-file and per-row errors are listed; not an exhaustive field-by-field audit.',
  productionSecretVerified:false,productionPublished:false,premiumRestored:false,
 };
}

if(typeof document!=='undefined'){
 const input=document.querySelector<HTMLInputElement>('#json-file')!;
 const output=document.querySelector<HTMLElement>('#result')!;
 const status=document.querySelector<HTMLElement>('#status')!;
 const clear=document.querySelector<HTMLButtonElement>('#clear')!;
 const provenance=JSON.parse(document.querySelector('#provenance')!.textContent||'{}');
 document.querySelector('#source')!.textContent=`核心基準 ${provenance.baseline||'未知'} · 完全離線`;
 let generation=0;
 function reset(){generation++;input.value='';output.replaceChildren();status.textContent='請選取本機 Fugle JSON。這裡不需要 API Key。';}
 clear.addEventListener('click',reset);
 function item(parent:HTMLElement,label:string,value:string){
  const row=document.createElement('div');row.className='row';
  const title=document.createElement('span'),content=document.createElement('strong');
  title.textContent=label;content.textContent=value;row.append(title,content);parent.append(row);
 }
 function taipei(s:string|null){return s?new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(s))+' 台灣時間':'未通過整份驗證';}
 input.addEventListener('change',async()=>{
  const run=++generation,file=input.files?.[0];output.replaceChildren();
  if(!file){reset();return;}
  status.textContent='只在此視窗的記憶體內檢查中…';
  try{
   if(file.size>MAX_BYTES)throw Error('FILE_TOO_LARGE');
   let data:unknown;
   try{data=JSON.parse(await file.text());}catch{throw Error('JSON_INVALID');}
   if(run!==generation)return;
   const report=validateFugleOffline(data);
   // Release raw file data; never put it in DOM, logs, storage or the report.
   data=null;
   if(run!==generation)return;
   status.textContent=report.engineAccepted?'本機 normalizer 接受這份資料；正式網站尚未驗收。':'本機 normalizer 未接受這份資料，請查看下方錯誤。';
   output.dataset.accepted=String(report.engineAccepted);
   item(output,'原始根數',report.rawBarCount===null?'找不到 data 陣列':String(report.rawBarCount));
   item(output,'有效完成 K 棒',report.completedBarCount===null?'整份驗證未過，暫不宣稱有效根數':String(report.completedBarCount));
   item(output,'逐列通過完成棒檢查',`${report.individuallyCompletedRows}（不代表整份資料通過）`);
   item(output,'第一根',taipei(report.firstTimestamp));
   item(output,'最後一根起點',taipei(report.lastTimestamp));
   item(output,'尾棒截止時間',taipei(report.lastEndTime));
   item(output,'程式成交量換算',report.conversionMatches===null?'未完成':`${report.conversionMatches} / ${report.completedBarCount} 符合原始 volume × 1,000`);
   item(output,'官方成交量單位','未驗證；換算一致不等於官方單位正確');
   item(output,'MA60 是否為有限值',report.ma60Finite?`是 · ${report.ma60}`:'否／不足60根或整份驗證失敗');
   const details=document.createElement('details');details.open=report.errors.length>0;
   const summary=document.createElement('summary');summary.textContent=`引擎發現的驗證錯誤（${report.errors.length}）`;details.append(summary);
   const note=document.createElement('p');note.textContent='原引擎遇錯即停。以下列出整份及逐列檢查發現的所有錯誤，不代表已窮舉每列的所有欄位錯誤。';details.append(note);
   for(const issue of report.errors){const p=document.createElement('p');p.className='issue';p.textContent=`${issue.scope}：${issue.code}`;details.append(p);}
   if(!report.errors.length){const p=document.createElement('p');p.textContent='此次引擎檢查沒有回報錯誤。';details.append(p);}
   output.append(details);
   const label=document.createElement('label');label.htmlFor='summary';label.textContent='可自行選取複製的安全驗收摘要（不含原始回應）';
   const text=document.createElement('textarea');text.id='summary';text.readOnly=true;text.rows=12;
   text.value=JSON.stringify({baseline:provenance.baseline,normalizerSha256:provenance.sources?.['lib/fugle-60m.ts'],...report},null,2);
   output.append(label,text);
  }catch(e){
   if(run!==generation)return;
   const code=e instanceof Error&&['FILE_TOO_LARGE','JSON_INVALID'].includes(e.message)?e.message:'LOCAL_TOOL_ERROR';
   status.textContent=code==='FILE_TOO_LARGE'?'檔案超過1 MiB上限，未讀取內容。':code==='JSON_INVALID'?'檔案不是有效 JSON，請選取原始 Fugle JSON。':'本機工具無法完成驗證。';
   item(output,'錯誤碼',code);
  }finally{if(run===generation)input.value='';}
 });
}
