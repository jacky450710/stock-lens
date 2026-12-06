// Compatibility shim for the unlocked build: no account or membership gate.
export async function memberToken(_req:Request){return ''}
export function supabaseFailure(e:unknown){console.error('Market service failed',e);return Response.json({error:'資料服務暫時無法完成操作，請稍後再試。'},{status:503,headers:{'Cache-Control':'no-store'}})}
