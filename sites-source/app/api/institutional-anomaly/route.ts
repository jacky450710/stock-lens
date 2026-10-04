import {GET as marketFlowGET} from '@/app/api/market-flow/route';
import {backfillTwseDay,finalizeInstitutionalHistory} from '@/lib/institutional-market-history';
import {backfillTpexDay,finalizeTpexHistory} from '@/lib/institutional-tpex-history';
import {refreshAnomalyUniverse} from '@/lib/institutional-history-sync';
import {readInstitutionalStock} from '@/lib/institutional-reader';
import {readAnomalySummary,stockAnomalySnapshot} from '@/lib/institutional-anomaly-snapshot';
export async function GET(req:Request){
 try{const params=new URL(req.url).searchParams;
 if(params.get('refresh')==='1'&&params.get('twseDate')){const date=params.get('twseDate')!;if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Date.parse(date)<Date.now()-100*86400000||Date.parse(date)>Date.now())return Response.json({error:'日期超出增量範圍'},{status:400});return Response.json(await backfillTwseDay(date),{headers:{'Cache-Control':'no-store'}})}
 if(params.get('refresh')==='1'&&params.get('twseFinalize')==='1')return Response.json(await finalizeInstitutionalHistory('TWSE'),{headers:{'Cache-Control':'no-store'}});
 if(params.get('refresh')==='1'&&params.get('tpexDate')){const date=params.get('tpexDate')!;if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Date.parse(date)<Date.now()-100*86400000||Date.parse(date)>Date.now())return Response.json({error:'日期超出增量範圍'},{status:400});return Response.json(await backfillTpexDay(date),{headers:{'Cache-Control':'no-store'}})}
 if(params.get('refresh')==='1'&&params.get('tpexFinalize')==='1')return Response.json(await finalizeTpexHistory(),{headers:{'Cache-Control':'no-store'}});
 const symbol=new URL(req.url).searchParams.get('symbol');
 if(symbol){if(!/^\d{4,6}$/.test(symbol))return Response.json({error:'股號格式錯誤'},{status:400});return Response.json(await readInstitutionalStock(symbol))}
 const refresh=new URL(req.url).searchParams.get('refresh')==='1';
 let existing=await readAnomalySummary();
 let progress:any=null;
 if(refresh || !existing?.records?.length || (existing.coverage?.sessions && existing.coverage.sessions<21)) {
  const url=new URL('/api/market-flow?mode=history',req.url);
  if(refresh)url.searchParams.set('refresh','1');
  const response=await marketFlowGET(new Request(url,{headers:req.headers}));
  if(!response.ok)return response;
  const flow=await response.json();
  progress={processedSessions:flow.historyDays,historyComplete:flow.historyDays>=21};
 }

 const started=performance.now(),s=await readAnomalySummary();const {rows,...ranking}=s;return Response.json({...ranking,...(progress?{refreshProgress:progress}:{})},{headers:{'Server-Timing':`snapshot;dur=${(performance.now()-started).toFixed(1)}`,'Cache-Control':refresh?'no-store':'public, max-age=30, stale-while-revalidate=300'}});
 }catch(e){console.error('Anomaly snapshot read failed',e);return Response.json({status:'REQUEST_FAILED',error:'法人異常資料暫時無法取得'},{status:503})}
}
