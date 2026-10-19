/* Online-only financial data: do not cache quotes, pages or authentication responses. */
self.addEventListener('install',event=>{self.skipWaiting()});
self.addEventListener('activate',event=>{event.waitUntil(self.clients.claim())});
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.mode!=='navigate'||url.origin!==self.location.origin||url.pathname!=='/')return;
 event.respondWith(fetch(event.request).catch(()=>new Response(`<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0b0f14"><title>股析｜目前離線</title><style>body{margin:0;background:#0b0f14;color:#e1e6eb;font:18px/1.8 system-ui;display:grid;min-height:100dvh;place-items:center}main{max-width:420px;padding:32px}h1{color:#e5c16e}a{display:inline-block;background:#e5c16e;color:#11171e;padding:10px 20px;border-radius:6px;text-decoration:none}p{color:#a8b7c4}</style><main><h1>股析</h1><h2>目前沒有網路連線</h2><p>查詢股票與更新行情需要網路。連線恢復後，請重新開啟。</p><a href="/">重新連線</a></main></html>`,{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})));
});
