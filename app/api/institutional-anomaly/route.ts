import {refreshAnomalyUniverse} from '@/lib/institutional-history-sync';
import {readInstitutionalStock} from '@/lib/institutional-reader';
import {readAnomalySummary,stockAnomalySnapshot} from '@/lib/institutional-anomaly-snapshot';
export async function GET(req:Request){
 try{const symbol=new URL(req.url).searchParams.get('symbol');
 if(symbol){if(!/^\d{4,6}$/.test(symbol))return Response.json({error:'股號格式錯誤'},{status:400});return Response.json(await readInstitutionalStock(symbol))}
 const refresh=new URL(req.url).searchParams.get('refresh')==='1';
 const symbols=new URL(req.url).searchParams.get('symbols')?.split(',');
 if(symbols&&(symbols.length>5||symbols.some(s=>!/^\d{4,6}$/.test(s))))return Response.json({error:'每次最多補齊五檔有效股號'},{status:400});
 const progress=refresh?await refreshAnomalyUniverse(true,symbols):null;
 const started=performance.now(),s=await readAnomalySummary();const {rows,...ranking}=s;return Response.json({...ranking,...(progress?{refreshProgress:progress}:{})},{headers:{'Server-Timing':`snapshot;dur=${(performance.now()-started).toFixed(1)}`,'Cache-Control':refresh?'no-store':'public, max-age=30, stale-while-revalidate=300'}});
 }catch(e){console.error('Anomaly snapshot read failed',e);return Response.json({status:'REQUEST_FAILED',error:'法人異常資料暫時無法取得'},{status:503})}
}
