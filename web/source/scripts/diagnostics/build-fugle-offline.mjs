import {build} from 'esbuild';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const git=promisify(execFile);
const baseline='1274a372a13c972190f099c7d9357912585e9fd0';
const sha=b=>createHash('sha256').update(b).digest('hex');
const result=await build({entryPoints:['scripts/diagnostics/fugle-offline-entry.ts'],bundle:true,platform:'browser',format:'iife',
 target:['es2020','safari15.4'],treeShaking:true,minify:true,write:false,metafile:true});
const sources={};
for(const path of Object.keys(result.metafile.inputs)){
 const bytes=readFileSync(path);sources[path]=sha(bytes);
 if(path.startsWith('lib/')){
  const {stdout:original}=await git('git',['show',baseline+':'+path],{encoding:'buffer'});
  if(!bytes.equals(original))throw Error('Core differs from declared baseline: '+path);
 }
 if(/server-snapshot|server-fugle|membership|cloudflare|node_modules/.test(path))throw Error('Non-isolated dependency: '+path);
}
const script=result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
// An inert endpoint string remains in the shared config; no request function is bundled.
if(/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage|indexedDB|FUGLE_API_KEY/.test(script))throw Error('Forbidden runtime capability in offline bundle');
const style=`:root{color-scheme:light dark;font-family:-apple-system,BlinkMacSystemFont,"PingFang TC","Noto Sans TC",sans-serif;line-height:1.6}*{box-sizing:border-box}body{margin:0;background:#0b1729;color:#f4f8ff}main{max-width:860px;margin:auto;padding:24px 18px 64px}h1{font-size:25px;line-height:1.4}h2{font-size:20px}p{overflow-wrap:anywhere}.card{background:#142b46;border:1px solid #365675;border-radius:18px;padding:20px;margin:18px 0}.note{color:#afc0d5;font-size:15px}label{display:block;font-size:16px;margin:12px 0}input{display:block;max-width:100%;font-size:16px;padding:12px 0}button{font-size:16px;min-height:44px;border:1px solid #53e7bd;background:#142b46;color:#f4f8ff;border-radius:10px;padding:8px 16px}.row{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;padding:12px 0;border-bottom:1px solid #365675;min-width:0}.row span{color:#afc0d5}.row strong{overflow-wrap:anywhere;font-variant-numeric:tabular-nums;font-weight:600}summary{cursor:pointer;padding:12px 0;min-height:44px;font-size:17px}textarea{width:100%;font-size:15px;line-height:1.6;padding:12px;border:1px solid #365675;background:#0b1729;color:#f4f8ff;border-radius:10px}.issue{font-family:ui-monospace,monospace;font-size:14px;overflow-wrap:anywhere}#status{font-weight:600;color:#53e7bd}#source{font-size:13px;overflow-wrap:anywhere}@media(min-width:650px){.row{grid-template-columns:minmax(180px,1fr) minmax(0,2fr)}}@media(prefers-color-scheme:light){body{background:#f4f8fb;color:#15283e}.card{background:white;border-color:#b8cad8}.note,.row span{color:#4c6277}button{background:#e6f6f0;color:#113d30}.row{border-color:#d4e0e9}textarea{background:#f4f8fb;color:#15283e}#status{color:#126344}}`;
const cspHash=text=>createHash('sha256').update(text).digest('base64');
const csp=`default-src 'none'; script-src 'sha256-${cspHash(script)}'; style-src 'sha256-${cspHash(style)}'; connect-src 'none'; img-src 'none'; font-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'`;
const html=`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>Fugle 2330｜完全離線驗收</title><style>${style}</style></head><body><main><h1>Fugle 2330 · 60分K離線驗收</h1><p id="source"></p><section class="card"><h2>只選JSON，不輸入金鑰</h2><p>檔案只在此視窗記憶體中處理。不連線、不上傳、不保存原始資料。</p><label for="json-file">選取本機 Fugle historical/candles 原始 JSON（最多1 MiB）</label><input id="json-file" type="file" accept=".json,application/json"><button id="clear" type="button">清除畫面與檔案</button><p id="status" role="status" aria-live="polite">請選取本機 Fugle JSON。這裡不需要 API Key。</p></section><section class="card"><h2>驗收範圍</h2><p>直接使用 Stock Lens 現有 normalizeFugle60m、發布格式檢查及 hourlyIndicators。固定驗證2330／上市／60分，使用這台Mac的目前時間判斷K棒是否完成。</p><p class="note">volume × 1,000 是既有程式的換算規則，不代表官方單位已驗證。正常化通過不代表正式Secret有效、正式快取已發布或Premium網站已恢復。</p></section><section id="result" class="card" aria-label="本機驗收結果"></section><noscript><p>請在Safari啟用JavaScript，程式僅於本機執行。</p></noscript></main><script id="provenance" type="application/json">${JSON.stringify({baseline,sources})}</script><script>${script}</script></body></html>`;
mkdirSync('tools',{recursive:true});
writeFileSync('tools/fugle-2330-offline.html',html);
console.log(JSON.stringify({file:'tools/fugle-2330-offline.html',bytes:Buffer.byteLength(html),sha256:sha(html),baseline,sources}));
