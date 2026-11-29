'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Activity,ArrowRight,Eye,EyeOff,Layers3,LockKeyhole,ScanLine} from 'lucide-react';
import {PremiumThemeToggle} from '../../preview/premium-theme';
import {memberAPI} from '@/lib/email-client';
import './login-screen.css';

const unavailable='會員服務暫時無法連線，請稍後再試。';
const features=[
 {icon:Activity,label:'盤前與夜盤脈動'},
 {icon:Layers3,label:'法人資券籌碼'},
 {icon:ScanLine,label:'獨家戰法選股'},
];

function credentialMessage(error:unknown,signup:boolean){
 const code=(error as {errorCode?:string})?.errorCode;
 if(code==='RATE_LIMITED')return '嘗試次數過多，請稍後再試。';
 if(!signup&&code==='INVALID_LOGIN')return '帳號或密碼錯誤。';
 if(signup&&code==='EMAIL_REGISTERED')return '無法用此 Email 建立帳號，請嘗試登入。';
 if(signup&&code==='INVALID_CREDENTIALS')return '請輸入有效 Email 與至少 10 字元的密碼。';
 return unavailable;
}

export function LoginScreen({loading=false,profileError=false}:{loading?:boolean;profileError?:boolean}){
 const [mode,setMode]=useState<'login'|'signup'>('login');
 const [email,setEmail]=useState('');
 const [password,setPassword]=useState('');
 const [confirm,setConfirm]=useState('');
 const [showPassword,setShowPassword]=useState(false);
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const submitting=useRef(false);
 const signup=mode==='signup';
 useEffect(()=>{if(new URLSearchParams(location.search).get('signup')==='1')setMode('signup');},[]);

 function changeMode(next:'login'|'signup'){
  if(submitting.current||mode===next)return;
  setMode(next);
  setPassword('');
  setConfirm('');
  setShowPassword(false);
  setError('');
 }

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(submitting.current)return;
  setError('');
  if(signup&&password!==confirm){setError('兩次輸入的密碼不一致。');return;}
  submitting.current=true;
  setBusy(true);
  try{
   await memberAPI(mode,{email,password,...(signup?{passwordConfirm:confirm}:{})});
   location.assign('/');
  }catch(cause){
   setError(credentialMessage(cause,signup));
   submitting.current=false;
   setBusy(false);
  }
 }

 const alert=error||(profileError?unavailable:'');
 return <main className="stock-login">
  <div className="stock-login-tools"><PremiumThemeToggle/></div>
  <section className="stock-login-card" aria-label="Stock Lens 會員入口">
   <div className="stock-login-brand">
    <span className="stock-login-mark">
     <svg viewBox="0 0 42 42" fill="none" aria-hidden="true">
      <path d="M21 3.5 37.5 13v16L21 38.5 4.5 29V13L21 3.5Z" stroke="currentColor" strokeWidth="1.5"/>
      <circle cx="21" cy="21" r="12" stroke="currentColor" strokeOpacity=".45"/>
      <path d="M15 20v9m6-17v13m6-10v10" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round"/>
      <path d="M15 22v4m6-10v5m6-3v4" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/>
     </svg>
    </span>
    <h1>Stock Lens</h1>
    <p>台股籌碼與技術面分析系統</p>
   </div>
   {loading?<p className="stock-login-check" role="status"><span className="stock-login-spinner"/>確認會員狀態…</p>:<>
    <div className="stock-login-tabs" role="group" aria-label="會員帳號操作">
     <button type="button" aria-pressed={!signup} disabled={busy} onClick={()=>changeMode('login')}>會員登入</button>
     <button type="button" aria-pressed={signup} disabled={busy} onClick={()=>changeMode('signup')}>建立帳號</button>
    </div>
    {signup&&<p className="stock-login-trial">註冊即可獲得 5 次免費個股分析。</p>}
    <form onSubmit={submit} aria-busy={busy}>
     <label htmlFor="stock-login-email">電子郵件</label>
     <input id="stock-login-email" name="username" type="email" required maxLength={254}
      autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="name@example.com" value={email}
      readOnly={busy} onChange={event=>setEmail(event.target.value)}/>
     <label htmlFor="stock-login-password">密碼</label>
     <div className="stock-login-password">
      <input id="stock-login-password" name="password" type={showPassword?'text':'password'} required
       minLength={signup?10:undefined} maxLength={256} autoComplete={signup?'new-password':'current-password'}
       placeholder={signup?'至少 10 字元':'輸入密碼'} value={password} readOnly={busy}
       onChange={event=>setPassword(event.target.value)}/>
      <button type="button" aria-pressed={showPassword} aria-label={showPassword?'隱藏密碼':'顯示密碼'}
       onClick={()=>setShowPassword(visible=>!visible)}>
       {showPassword?<EyeOff size={19} aria-hidden="true"/>:<Eye size={19} aria-hidden="true"/>}
      </button>
     </div>
     {signup&&<>
      <label htmlFor="stock-login-confirm">確認密碼</label>
      <input id="stock-login-confirm" name="passwordConfirm" type="password" required minLength={10} maxLength={256}
       autoComplete="new-password" value={confirm} readOnly={busy} onChange={event=>setConfirm(event.target.value)}/>
     </>}
     {alert&&<p className="stock-login-alert" role="alert">{alert}</p>}
     <button className="stock-login-submit" type="submit" disabled={busy}>
      {busy?<><span className="stock-login-spinner" aria-hidden="true"/>處理中…</>:<>
       {signup?'建立帳號':'登入 Stock Lens'}<ArrowRight size={18} aria-hidden="true"/>
      </>}
     </button>
    </form>
   </>}
   <ul className="stock-login-features" aria-label="核心功能">{features.map(({icon:Icon,label})=>
    <li key={label}><Icon size={16} aria-hidden="true"/><span>{label}</span></li>)}</ul>
  </section>
  <footer className="stock-login-footer"><span>© Stock Lens</span><span><LockKeyhole size={14} aria-hidden="true"/>會員支援請聯絡 Jacky</span></footer>
 </main>;
}
