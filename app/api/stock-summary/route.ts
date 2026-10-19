import {withLockedApi} from '@/lib/locked-request-access';
import {readMarketSnapshot} from '@/lib/market-snapshot-backfill';
import {readSnapshot} from '@/lib/server-snapshot';
import {attachReadyInstitutional} from '@/lib/institutional-reader';
import catalog from '@/lib/data/stocks.json';
async function GETImpl(req:Request){
 const id=new URL(req.url).searchParams.get('id')||'';
 if(!/^\d{4,6}$/.test(id))return Response.json({error:'股號格式錯誤'},{status:400});
 const stored=await readSnapshot<any>(`stock:${id}`),data=stored?.data;
 const stock=catalog.stocks.find(s=>s.id===id);
 const fallback=await readMarketSnapshot(id,stock?.market||'');
 const useMarket=fallback?.priceDataDate&&(fallback.priceDataDate>(data?.priceDataDate||data?.bars?.at(-1)?.date||''));
 const primary=useMarket?fallback:data;
 const base={id,source:primary?.source||data?.source||fallback?.source,name:data?.name||stock?.name||id,market:data?.market||stock?.market,bars:(primary?.bars||fallback?.bars||[]).slice(-2),priceDataDate:primary?.priceDataDate??fallback?.priceDataDate??null};
 const enriched=await attachReadyInstitutional(base);
 // Public summary only, never a complete quota-gated analysis result.
 const last=base.bars.at(-1);const quote=last?{id,market:base.market,price:last.close,open:last.open,high:last.high,low:last.low,volume:last.volume,previous:last.previousClose??null,previousTradeDate:last.previousTradeDate??null,change:last.change??null,changePct:last.changePct??last.changePercent??null,tradeDate:last.date||last.tradeDate,time:(last.date||last.tradeDate)+'T14:30:00+08:00',source:last.source||base.source,canonical:true}:null;
 return Response.json({...enriched,quote},{headers:{'Cache-Control':'public, max-age=30, stale-while-revalidate=300'}});
}

export const GET=withLockedApi(GETImpl);
