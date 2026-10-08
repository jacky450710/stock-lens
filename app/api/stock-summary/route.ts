import {readMarketSnapshot} from '@/lib/market-snapshot-backfill';
import {readSnapshot} from '@/lib/server-snapshot';
import {attachReadyInstitutional} from '@/lib/institutional-reader';
import catalog from '@/lib/data/stocks.json';
export async function GET(req:Request){
 const id=new URL(req.url).searchParams.get('id')||'';
 if(!/^\d{4,6}$/.test(id))return Response.json({error:'股號格式錯誤'},{status:400});
 const stored=await readSnapshot<any>(`stock:${id}`),data=stored?.data;
 const stock=catalog.stocks.find(s=>s.id===id);
 const fallback=data?.bars?.length?null:await readMarketSnapshot(id,stock?.market||'');
 const base={id,source:data?.source||fallback?.source,name:data?.name||stock?.name||id,market:data?.market||stock?.market,bars:(data?.bars||fallback?.bars||[]).slice(-2),priceDataDate:data?.priceDataDate??fallback?.priceDataDate??null};
 const enriched=await attachReadyInstitutional(base);
 // Public summary only, never a complete quota-gated analysis result.
 return Response.json(enriched,{headers:{'Cache-Control':'public, max-age=30, stale-while-revalidate=300'}});
}
