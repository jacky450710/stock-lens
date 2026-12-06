import {withLockedApi} from '@/lib/locked-request-access';
import {locked} from '@/lib/site-mode';
import {env} from 'cloudflare:workers';
async function GETImpl(req:Request){
 locked(); // Locked-only build: invalid configuration is rejected by the boundary.
 const emailTransport=(env as any).RESEND_API_KEY&&(env as any).AUTH_EMAIL_FROM?'ready':'email delivery pending credential';
 try{const {authenticated}=await import('@/lib/membership');const m=await authenticated(req);return Response.json({mode:m.role==='admin'&&!m.suspended?'admin':m.mode,emailTransport},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({mode:'unauthorized',emailTransport},{headers:{'Cache-Control':'no-store'}})}
}

export const GET=withLockedApi(GETImpl);
