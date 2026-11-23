import {withLockedApi} from '@/lib/locked-request-access';
import {pagesStockNews} from '@/lib/stock-news-cache';
import {locked} from '@/lib/site-mode';
import {readSnapshot} from '@/lib/server-snapshot';
async function GETImpl(req:Request){const symbol=new URL(req.url).searchParams.get('id')||'';if(!/^\d{4,6}$/.test(symbol))return Response.json({error:'INVALID_SYMBOL'},{status:400});if(locked()){const membership=await import('@/lib/membership');try{const saved=await readSnapshot<any>(`stock:${symbol}`);await membership.canReadStock(req,symbol,saved?.data?.bars?.at(-1)?.date||saved?.dataDate||null)}catch(e){return membership.failure(e)}}const data=await pagesStockNews(symbol);return Response.json(data,{headers:{'Cache-Control':'no-store'}});}

export const GET=withLockedApi(GETImpl);
