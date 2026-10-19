import {withLockedApi} from '@/lib/locked-request-access';
import {waitUntil} from 'cloudflare:workers';
import {readEtf,refreshEtf} from '@/lib/etf-holdings';
import {bootstrapUniverse} from '@/lib/etf-universe';
import {locked,authenticated,AccessError,failure} from '@/lib/membership';
async function GETImpl(req:Request){try{
 if(locked()&&!(await authenticated(req)).canAnalyze)throw new AccessError('請登入並確認會員權限',403);const params=new URL(req.url).searchParams,kind=params.get('kind')==='active'?'active':'passive',selected=params.get('etf')||undefined,symbol=params.get('symbol')||undefined,period=params.get('period')||undefined,view=params.get('view')||'single';
 if(period&&!/^\d{4}-\d{2}-\d{2} → \d{4}-\d{2}-\d{2}$/.test(period))return Response.json({error:'比較期間無效'},{status:400});
 if(selected&&!/^00\d{2,4}[A-Z]?$/.test(selected)||symbol&&!/^\d{4,6}$/.test(symbol))return Response.json({error:'請輸入有效代號'},{status:400});
 await bootstrapUniverse();const saved=await readEtf(kind,selected,symbol,period);
 // Return trusted D1 immediately; background work is explicitly retained by the Worker.
 if(saved){waitUntil((view==='resonance'?Promise.all([refreshEtf('active',params.get('refresh')==='1'),refreshEtf('passive',params.get('refresh')==='1')]):refreshEtf(kind,params.get('refresh')==='1',selected)).catch(e=>console.error('ETF background refresh failed',e instanceof Error?e.message:'refresh failed')));return Response.json(saved,{headers:{'Cache-Control':'no-store'}})}
 return Response.json(await refreshEtf(kind,false,selected,symbol),{headers:{'Cache-Control':'no-store'}});
}catch(e){return failure(e)}}

export const GET=withLockedApi(GETImpl);
