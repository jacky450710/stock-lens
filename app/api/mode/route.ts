import {locked} from '@/lib/site-mode';
import {env} from 'cloudflare:workers';
export async function GET(req:Request){
 if(!locked())return Response.json({mode:'unlocked'},{headers:{'Cache-Control':'no-store'}});
 const emailTransport=(env as any).RESEND_API_KEY&&(env as any).AUTH_EMAIL_FROM?'ready':'email delivery pending credential';
 try{const {authenticated}=await import('@/lib/membership');const m=await authenticated(req);return Response.json({mode:m.role==='admin'&&!m.suspended?'admin':m.mode,emailTransport},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({mode:'unauthorized',emailTransport},{headers:{'Cache-Control':'no-store'}})}
}
