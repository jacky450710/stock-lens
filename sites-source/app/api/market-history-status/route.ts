import {marketHistoryStatus} from '@/lib/market-history-backfill';
import {memberToken} from '@/lib/supabase-server';
export async function GET(req:Request){await memberToken(req);return Response.json(await marketHistoryStatus(),{headers:{'Cache-Control':'no-store'}})}
