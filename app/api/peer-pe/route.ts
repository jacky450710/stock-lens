import {withLockedApi} from '@/lib/locked-request-access';
import {readPeerPe} from '@/lib/peer-pe-store';
import {readSnapshot} from '@/lib/server-snapshot';
import {locked} from '@/lib/site-mode';
async function GETImpl(req:Request){
 const id=new URL(req.url).searchParams.get('id')||'';
 if(!/^\d{4,6}$/.test(id))return Response.json({error:'請輸入有效股票代號'},{status:400});
 try{
  if(locked()){const membership=await import('@/lib/membership');await membership.canReadStock(req,id,(await readSnapshot<any>('stock:'+id))?.data?.bars?.at(-1)?.date||null);}
  return Response.json(await readPeerPe(id),{headers:{'Cache-Control':locked()?'private, no-store':'public, max-age=300'}});
 }catch(e){if(locked()){const membership=await import('@/lib/membership');if(e instanceof membership.AccessError)return membership.failure(e)}return Response.json({status:'unavailable',sampleCount:0},{status:503});}
}

export const GET=withLockedApi(GETImpl);
