import {readCloseStatus} from '@/lib/post-close-refresh';
import {memberToken} from '@/lib/supabase-server';
export async function GET(req:Request){await memberToken(req);return Response.json(await readCloseStatus(),{headers:{'Cache-Control':'no-store'}})}
