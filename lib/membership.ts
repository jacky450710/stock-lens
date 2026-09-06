import {env} from 'cloudflare:workers';
export class MemberError extends Error{constructor(message:string,public status=403){super(message)}}
export function memberDb(){if(!env.DB)throw new MemberError('會員服務暫時無法連線，請稍後再試。',503);return env.DB}
export function identity(req:Request){const id=req.headers.get('oai-authenticated-user-id'),email=req.headers.get('oai-authenticated-user-email');if(!id||!email)throw new MemberError('請先登入會員，再使用個股分析。',401);return {id,email}}
export function sameOrigin(req:Request){if(req.headers.get('origin')!==new URL(req.url).origin)throw new MemberError('請從本站頁面操作。',403)}
export function isAdmin(email:string){const configured=String((env as any).MEMBERSHIP_ADMIN_EMAIL||'').trim().toLowerCase();return !!configured&&email.trim().toLowerCase()===configured}
export function adminIdentity(req:Request){const u=identity(req);if(!isAdmin(u.email))throw new MemberError('此帳號沒有會員管理權限。',403);return u}
export async function readMember(id:string){return memberDb().prepare('SELECT m.*, (SELECT COALESCE(SUM(charged),0) FROM member_analyses a WHERE a.member_id=m.id) AS used FROM members m WHERE m.id=?').bind(id).first() as Promise<any>}
export function memberView(m:any){return {email:m.email,remaining:Math.max(0,m.credits-m.used),used:m.used,credits:m.credits,expiresAt:m.expires_at,suspended:!!m.suspended,active:!m.suspended&&m.expires_at>Date.now()}}
export function memberFailure(e:unknown){if(!(e instanceof MemberError))console.error('Membership service failure',e);return Response.json({error:e instanceof MemberError?e.message:'會員服務暫時無法完成操作，請稍後重試。'},{status:e instanceof MemberError?e.status:503,headers:{'Cache-Control':'no-store'}})}
export async function startAnalysis(req:Request){sameOrigin(req);const u=identity(req),m=await readMember(u.id);if(!m)throw new MemberError('請先到會員中心啟用 5 次免費試用。',403);if(m.suspended)throw new MemberError('此帳號已暫停，請聯絡 Jacky。',403);
 const now=Date.now();const lock=await memberDb().prepare('UPDATE members SET last_request_at=? WHERE id=? AND suspended=0 AND last_request_at<?').bind(now,u.id,now-10000).run();if(!lock.meta.changes)throw new MemberError('請間隔 10 秒再查詢，避免重複送出。',429);return u;
}
// One SQLite statement decides and records trial usage atomically, including concurrent requests.
export async function finishAnalysis(id:string,stock:string,date:string){const db=memberDb(),now=Date.now();await db.prepare(`INSERT OR IGNORE INTO member_analyses (member_id,stock_id,trade_date,charged,created_at)
 SELECT id,?,?,CASE WHEN expires_at>? THEN 0 ELSE 1 END,? FROM members
 WHERE id=? AND suspended=0 AND (expires_at>? OR credits>(SELECT COALESCE(SUM(charged),0) FROM member_analyses WHERE member_id=?))`).bind(stock,date,now,now,id,now,id).run();
 const granted=await db.prepare('SELECT a.member_id FROM member_analyses a JOIN members m ON m.id=a.member_id WHERE a.member_id=? AND a.stock_id=? AND a.trade_date=? AND m.suspended=0').bind(id,stock,date).first();if(!granted)throw new MemberError('5 次免費分析已用完。請到會員中心查看開通方式。',402);return memberView(await readMember(id));
}
