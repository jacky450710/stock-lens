import {withLockedApi} from '@/lib/locked-request-access';
import {env} from 'cloudflare:workers';
import {locked} from '@/lib/site-mode';
import {CONSISTENCY_AUDIT_VERSION} from '@/lib/stock-consistency-audit';
/** Read-only aggregate diagnostics. No symbols/private data or background writes. */
async function GETImpl(req:Request){
 if(locked()){const {requireAdmin,failure}=await import('@/lib/membership');try{await requireAdmin(req)}catch(e){return failure(e)}}
 const row=await ((env as any).DB as D1Database).prepare('SELECT status,payload,updated_at FROM stock_consistency_audits WHERE id=?').bind(CONSISTENCY_AUDIT_VERSION).first<any>().catch(()=>null);
 return Response.json(row?{status:row.status,...JSON.parse(row.payload)}:{status:'pending'},{headers:{'Cache-Control':'no-store'}});
}

export const GET=withLockedApi(GETImpl);
