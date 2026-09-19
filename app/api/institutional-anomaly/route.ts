import {refreshAnomalyUniverse} from '@/lib/institutional-history-sync';
import {readSnapshot} from '@/lib/server-snapshot';
import {readAnomalySummary,stockAnomalySnapshot} from '@/lib/institutional-anomaly-snapshot';
export async function GET(req:Request){
 try{const symbol=new URL(req.url).searchParams.get('symbol');
 if(symbol){if(!/^\d{4,6}$/.test(symbol))return Response.json({error:'股號格式錯誤'},{status:400});const stored=await readSnapshot<any>(`stock:${symbol}`);if(!stored)return Response.json({status:'INSUFFICIENT_HISTORY',symbol,records:[]});const s=await stockAnomalySnapshot(stored.data);const {canonicalDays,...publicData}=s;return Response.json(publicData)}
 const refresh=new URL(req.url).searchParams.get('refresh')==='1';
 const progress=refresh?await refreshAnomalyUniverse(true):null;
 const s=await readAnomalySummary();return Response.json({...s,...(progress?{refreshProgress:progress}:{})},{headers:{'Cache-Control':refresh?'no-store':'public, max-age=30, stale-while-revalidate=300'}});
 }catch(e){console.error('Anomaly snapshot read failed',e);return Response.json({status:'REQUEST_FAILED',error:'法人異常資料暫時無法取得'},{status:503})}
}
