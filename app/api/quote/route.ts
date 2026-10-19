import {withLockedApi} from '@/lib/locked-request-access';
import {savedQuote,refreshQuote} from '@/lib/live-quote-service';
import {quotePollDelay} from '@/lib/live-market';
import {memberToken,supabaseFailure} from '@/lib/supabase-server';
async function GETImpl(req:Request){
 const params=new URL(req.url).searchParams,id=params.get('id')||'',headers={'Cache-Control':'no-store'};if(!/^\d{4,6}$/.test(id))return Response.json({error:'股號格式錯誤'},{status:400,headers});
 try{await memberToken(req);const saved=await savedQuote(id);if(saved&&params.get('refresh')!=='1')return Response.json({...saved,cacheStatus:'snapshot',needsRefresh:Date.now()-Date.parse(saved.checkedAt||saved.time)>=quotePollDelay(),checkedAt:saved.checkedAt||saved.time},{headers});const quote=await refreshQuote(id);return Response.json(quote,{headers});}catch(e){if(String(e).includes('QUOTE_'))return Response.json({error:'報價暫時無法更新，保留最近有效資料'},{status:503,headers});return supabaseFailure(e);}
}

export const GET=withLockedApi(GETImpl);
