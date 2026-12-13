import {VERIFIED_2026_CLOSURES} from './institutional-calendar-evidence';

export const PREMARKET_MARKETS=[['^DJI','道瓊'],['^GSPC','S&P 500'],['^IXIC','那斯達克'],['^SOX','費城半導體'],['TSM','台積電 ADR'],['UMC','聯電 ADR'],['ASX','日月光 ADR'],['NVDA','輝達'],['TSLA','特斯拉']] as const;
export const PREMARKET_MACRO=[['TWD=X','USD/TWD'],['^TNX','美國10年期公債殖利率']] as const;
export const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
export const pmNumber=(n:unknown,digits=2)=>finite(n)?n.toLocaleString('zh-TW',{minimumFractionDigits:digits,maximumFractionDigits:digits}):'尚無可核對數值';
export const pmSigned=(n:unknown,suffix='')=>finite(n)?`${n>0?'+':''}${n.toFixed(2)}${suffix}`:'尚未取得';
// Session dates follow TAIFEX trading days. Calendar timestamps use Taipei time.
export function shiftDate(day:string,offset:number){
 return new Date(Date.parse(day+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10);
}
export function isStockSession(day:string,closures:readonly string[]=VERIFIED_2026_CLOSURES){
 const weekday=new Date(day+'T00:00:00Z').getUTCDay();
 return weekday>0&&weekday<6&&!closures.includes(day);
}
export function businessDay(day:string,direction:1|-1,closures?:readonly string[]){
 let result=shiftDate(day,direction);
 while(!isStockSession(result,closures))result=shiftDate(result,direction);
 return result;
}
export function latestNightSession(now:Date,closures?:readonly string[]){
 const today=now.toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});
 const time=now.toLocaleTimeString('en-GB',{timeZone:'Asia/Taipei',hour12:false});
 return isStockSession(today,closures)&&time>='15:00:00'
  ?businessDay(today,1,closures)
  :businessDay(businessDay(today,-1,closures),1,closures);
}
export function nightLabel(night:any){
 return night.quoteDate&&night.quoteTime?night.quoteDate+' '+night.quoteTime+'（交易日 '+night.date+'）':night.date;
}
/** Also check the current clock: an old report can outlive its formerly valid contract. */
export function activeTaifexMonth(month: string, tradeDate: string, now?: Date) {
 if (!/^\d{6}$/.test(month)) return false;
 const year=Number(month.slice(0,4)), m=Number(month.slice(4));
 if (m<1 || m>12) return false;
 const wednesday=15+(3-new Date(Date.UTC(year,m-1,15)).getUTCDay()+7)%7;
 const expiry=month.slice(0,4)+'-'+month.slice(4)+'-'+String(wednesday);
 if (!tradeDate || tradeDate>expiry) return false;
 if (!now) return true;
 const local=now.toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});
 const time=now.toLocaleTimeString('en-GB',{timeZone:'Asia/Taipei',hour12:false});
 return local<expiry || local===expiry&&time<'13:30:00';
}

/** Keep the closing cohort on one NY session, including when a refresh returns an older bar. */
export function alignPremarketUS(rows:any[], retained:any[]=[]){
 const all=[...rows,...retained].filter(row=>row&&finite(row.close)&&/^\d{4}-\d{2}-\d{2}$/.test(row.date));
 const usTradeDate=all.map(row=>row.date).sort().at(-1)||null;
 const markets=PREMARKET_MARKETS.map(([symbol,name])=>{
  const current=rows.find(row=>row.symbol===symbol&&row.date===usTradeDate&&finite(row.close));
  const previous=all.find(row=>row.symbol===symbol&&row.date===usTradeDate);
  if(current)return current;
  if(previous)return {...previous,retained:true};
  return {symbol,name,date:usTradeDate,unavailable:true};
 });
 return {markets,usTradeDate};
}

export function buildPremarketReport(input:any){
 const {markets,usTradeDate}=alignPremarketUS(input?.markets||[]),macro=PREMARKET_MACRO.map(([symbol,name])=>({symbol,name,...(input?.macro||[]).find((q:any)=>q.symbol===symbol)})),night=input?.night&&activeTaifexMonth(input.night.contractMonth,input.night.date,new Date())?input.night:null,spot=input?.observations?.foreignSpot,net=input?.observations?.foreignFutures;
 const quote=(s:string)=>markets.find(q=>q.symbol===s),fact=(s:string)=>{const q=quote(s);return finite(q?.changePercent)?`${q.name} ${pmSigned(q.changePercent,'%')}（${q.date}）`:`${q?.name||s} 尚無可核對報價`;},fx=macro[0],yield10=macro[1];
 const nightPending=!!night&&(night.awaitingUpdate ?? ((night.tradeDate||night.date)<latestNightSession(new Date(),input?.nightClosures)));
 const reference=finite(night?.reference)?`來源參考價 ${pmNumber(night.reference)}（非日盤最後成交）`:'來源漲跌參考價，未提供基準數值';
 const nightTable=[
  {item:night?.quoteMode==='latest'?'夜盤最新（尚非收盤）':'夜盤收盤',value:night?`${pmNumber(night.close)} 點 · ${nightLabel(night)}${nightPending?' · 最新盤後待更新':''}`:'尚無可核對夜盤數值',comparison:night?`${night.contractMonth} · ${night.source}`:'不以日盤或推估值替代'},
  {item:'夜盤區間',value:finite(night?.low)&&finite(night?.high)?`${pmNumber(night.low)} ～ ${pmNumber(night.high)}`:'尚未取得夜盤高低點',comparison:'同一夜盤月契約的實際高低點'},
  {item:'日盤最後成交 → 夜盤最後成交',value:finite(night?.dayClose)&&finite(night?.close)?`${pmNumber(night.dayClose)} → ${pmNumber(night.close)}`:'尚缺同契約日盤最後成交',comparison:night?.dayDate?`日盤 ${night.dayDate}／夜盤 ${night.date}`:'不可將結算價當作日盤最後成交'},
  {item:'夜盤漲跌',value:finite(night?.change)?`${pmSigned(night.change)} 點${finite(night.changePercent)?' / '+pmSigned(night.changePercent,'%'):''}`:'尚未取得可比漲跌',comparison:reference}
 ];
 const direction=nightPending||!finite(night?.close)||!finite(night?.changePercent)?null:
  night.changePercent>.5?1:night.changePercent<-.5?-1:0;
 const signal=nightPending?'夜盤待更新':direction===null?'方向待確認':
  direction>0?'偏多開高':direction<0?'偏空開低':'震盪觀察';
 const rhythm=nightPending?`最新盤後待更新，${night.date} 資料僅供回顧；先觀察現貨與 ADR 的相對反應。`:
  direction===null?'夜盤資料未齊，不預設開盤方向；先觀察現貨與ADR的相對反應。':
  direction>0?'夜盤偏強，開盤觀察現貨是否延續與成交量配合。':
  direction<0?'夜盤偏弱，開盤觀察承接與夜盤低點。':'夜盤以震盪觀察，09:00後以現貨量價確認。';
 const settlement='月契約通常於第三個週三結算；假日調整與實際日期依期交所公告，留意近月換月。';
 const focus=[
  {title:'半導體與ADR相對表現',fact:[fact('^SOX'),fact('TSM'),fact('UMC'),fact('ASX')].join('；'),impact:'觀察先進製程、晶圓代工與封測開盤強弱；報價變化不等同已確認事件。'},
  {title:'AI與大型科技股風向',fact:[fact('NVDA'),fact('^IXIC'),fact('TSLA')].join('；'),impact:'觀察AI伺服器、供應鏈與車用族群是否出現現貨資金跟進。'},
  {title:'夜盤、匯率與利率',fact:`${night?`台指期 ${pmNumber(night.close)} 點（${night.date}）`:'夜盤未取得'}；USD/TWD ${pmNumber(fx.close)}${fx.date?'（'+fx.date+'）':''}；10年債 ${pmNumber(yield10.close)}${finite(yield10.close)?'%':''}${yield10.date?'（'+yield10.date+'）':''}`,impact:'觀察權值股開盤缺口、外匯與利率變化；缺少來源時不推估數字。'}
 ];
 const watch=[
  {indicator:'AI 伺服器',value:fact('NVDA'),observation:'比較供應鏈開盤強弱與成交量，非以美股漲跌直接推算台股。'},
  {indicator:'半導體 / 先進製程',value:fact('^SOX')+'；'+fact('TSM'),observation:'觀察晶圓代工、封測與先進製程相對表現。'},
  {indicator:'期貨籌碼',value:finite(net?.value)?`外資淨部位 ${pmNumber(net.value,0)} 口（${net.date}）`:'尚無可核對部位資料',observation:'價格方向不能替代法人部位；未取得時不填零。'},
  {indicator:'外資現貨',value:finite(spot?.amount)?`${pmSigned(spot.amount/1e8,'億')}（${spot.date}）`:'尚無可核對官方金額',observation:spot?.source||'等待官方買賣金額報表，不以期貨或ADR估計。'},
  {indicator:'外資期貨淨部位',value:finite(net?.value)?`${pmNumber(net.value,0)} 口（${net.date}）`:'尚無可核對數值',observation:net?.source||'未接到可驗證部位來源，不宣稱即時更新。'},
  {indicator:'USD/TWD',value:finite(fx.close)?`${pmNumber(fx.close)}（${fx.date}）`:'尚未取得',observation:'報價為每美元兌新台幣；留意匯率與外資風險偏好。'},
  {indicator:'美國10年期公債殖利率',value:finite(yield10.close)?`${pmNumber(yield10.close)}%（${yield10.date}）`:'尚未取得',observation:'Yahoo ^TNX顯示值以百分點呈現，未做額外倍數換算。'}
 ];
 return {...input,schemaVersion:2,markets,usTradeDate,macro,night,nightPending,dataCutoff:input?.generatedAt,conclusion:{signal,direction,summary:night?`台指期${night.contractMonth} ${pmNumber(night.close)} 點，${pmSigned(night.change)} 點；以來源時段與日期為準。`:'夜盤最新報價尚未取得；先參考有日期的國際股市與ADR資料。',drivers:[fact('^SOX'),fact('TSM'),fact('NVDA')],rhythm},nightTable,nightLevels:[{label:'盤勢格式判斷',value:rhythm},{label:'關鍵支撐',value:finite(night?.low)?`${pmNumber(night.low)}（夜盤低點，觀察參考）`:'尚未取得，不推算價位'},{label:'關鍵壓力',value:finite(night?.high)?`${pmNumber(night.high)}（夜盤高點，觀察參考）`:'尚未取得，不推算價位'},{label:'結算提醒',value:settlement}],focus,watch};
}
