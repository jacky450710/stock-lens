// Fresh anonymous browser only. No credentials, member cookies or private data.
import {spawn} from 'node:child_process';import {mkdtemp,readFile,rm,mkdir,writeFile} from 'node:fs/promises';import {existsSync} from 'node:fs';import {tmpdir} from 'node:os';
const base=process.env.LOCKED_URL||'https://stock-lens-locked-jacky.pages.dev',chrome=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync);
if(!chrome)throw Error('CHROME_NOT_INSTALLED');
const dir=await mkdtemp(tmpdir()+'/locked-login-smoke-'),profile=dir+'/profile',pause=ms=>new Promise(r=>setTimeout(r,ms)),report={url:base,anonymous:true,authenticatedMemberTested:false,pass:false},browser=spawn(chrome,['--headless','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{env:{...process.env,XDG_CONFIG_HOME:dir+'/config'},stdio:'ignore'});
let socket;
try{
 let port;for(let n=0;n<80;n++){try{port=(await readFile(profile+'/DevToolsActivePort','utf8')).split('\n')[0];break;}catch{}await pause(100);}if(!port)throw Error('CHROME_START_TIMEOUT');
 const targets=await (await fetch('http://127.0.0.1:'+port+'/json')).json(),target=targets.find(t=>t.type==='page');if(!target)throw Error('CHROME_PAGE_MISSING');
 socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
 let id=0;const pending=new Map(),assets=[],members=[],errors=[];
 socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);if(m.error)p?.reject(Error(m.error.message));else p?.resolve(m.result);}if(m.method==='Network.responseReceived'){const r=m.params.response,u=new URL(r.url);if(u.pathname.startsWith('/assets/'))assets.push({path:u.pathname,status:r.status});if(u.pathname==='/api/member')members.push(r.status);}if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);};
 const send=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});socket.send(JSON.stringify({id:key,method,params}));});
 await send('Runtime.enable');await send('Network.enable');await send('Page.enable');await send('Page.navigate',{url:base});
 let visible;for(let n=0;n<100;n++){await pause(200);const r=await send('Runtime.evaluate',{expression:`({checking:document.body?.innerText.includes('確認會員狀態'),email:!!document.querySelector('input[type="email"]'),login:!![...document.querySelectorAll('button')].find(b=>b.textContent==='登入 Stock Lens')})`,returnByValue:true});visible=r.result?.value;if(visible?.email&&visible?.login&&!visible.checking)break;}
 report.visible=visible;report.assets=assets;report.memberStatuses=members;report.javascriptErrors=errors;
 if(!visible?.login||!visible.email||visible.checking)throw Error('LOCKED_LOGIN_FORM_NOT_HYDRATED');
 if(!assets.length||assets.some(a=>![200,304].includes(a.status)))throw Error('LOCKED_CLIENT_ASSET_FAILURE');
 if(!members.includes(401)||errors.length)throw Error('LOCKED_ANONYMOUS_BROWSER_FAILURE');report.pass=true;
}catch(e){report.error=e.message;process.exitCode=1;}
finally{socket?.close();browser.kill('SIGTERM');await pause(300);if(browser.exitCode===null)browser.kill('SIGKILL');await mkdir('pages-verification',{recursive:true});await writeFile('pages-verification/locked-browser.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:100});}
