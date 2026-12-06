'use client';
import {useEffect,useState,type ReactNode} from 'react';
import {PremiumThemeHeader} from '../../preview/premium-theme';
import {memberAPI} from '@/lib/email-client';
import {LoginScreen} from './login-screen';
export const memberLabels:Record<string,string>={trial:'免費試用',active:'正式會員',pending:'待開通',suspended:'暫停',expired:'已到期'};
const date=(value:number)=>value?new Date(value).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false}):'—';
export function useMemberProfile(){const [data,setData]=useState<any>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');useEffect(()=>{let alive=true;const load=async()=>{try{const r=await fetch('/api/member?open=1',{cache:'no-store'});if(r.status===401){if(alive){setData(null);setError('')}return}const j=await r.json();if(!r.ok)throw Error(j.error);if(alive){setData(j);setError('')}}catch(e:any){if(alive)setError('會員資料暫時無法載入，請稍後再試。')}finally{if(alive)setLoading(false)}};void load();window.addEventListener('stock-lens-auth',load);return()=>{alive=false;window.removeEventListener('stock-lens-auth',load)}},[]);return {data,loading,error}}
export function MemberNav(){return <nav className="mobile-dock member-bottom-nav" aria-label="主要功能">{[['/','今日'],['/?tab=waterfall','資金流向'],['/?tab=ranking','籌碼排行榜'],['/?tab=watch','自選'],['/account','我的']].map(([url,label])=><a key={url} href={url} aria-current={url==='/account'?'page':undefined}>{label}</a>)}</nav>}
export function MemberDetails({data}:any){const m=data.member,exhausted=m.status==='trial'&&m.remaining===0;return <><section className="member-card"><h2>我的會員</h2><div className="member-info"><span>Email</span><b>{m.email}</b><span>帳號類型</span><b>{m.role==='admin'?'管理員':memberLabels[m.status]||'待開通'}</b><span>免費分析</span><b>{m.status==='active'||m.role==='admin'?'不限次數':`剩餘 ${m.remaining} 次`}</b><span>會員狀態</span><b>{memberLabels[m.status]||'待開通'}</b>{m.status==='active'&&m.expires_at>0&&<><span>會員到期日</span><b>{date(m.expires_at)}</b></>}</div>{exhausted&&<div className="member-notice"><b>免費試用次數已用完</b><p>請聯絡 Jacky 開通正式會員</p></div>}{!m.canAnalyze&&!exhausted&&<p className="member-notice">{m.status==='expired'?'會員已到期，請聯絡 Jacky續期':m.status==='suspended'?'會員已暫停，請聯絡 Jacky':'會員待開通，請聯絡 Jacky'}</p>}<div className="member-actions">{m.canAnalyze&&<a className="member-primary" href="/">進入 Stock Lens</a>}{m.role==='admin'&&m.status!=='suspended'&&<a href="/admin">進入 Jacky 管理後台</a>}<button onClick={()=>memberAPI('logout').then(()=>location.assign('/account'))}>登出</button></div></section><section className="member-card"><h2>最近分析</h2>{data.recent?.length?<ul className="member-history">{data.recent.map((r:any)=><li key={r.id}><time>{date(r.created_at)}</time><b>{r.stock_id} {r.company_name}</b><span className={r.charged?'history-charged':''}>{r.charged?'扣 1 次':'未扣次'}</span></li>)}</ul>:<p>尚無分析紀錄，完成第一次分析後會顯示於此。</p>}</section></>}
export function LockedGate({children}:{children:ReactNode}){
 const {data,loading,error}=useMemberProfile();
 if(!data)return <LoginScreen loading={loading} profileError={Boolean(error)}/>;
 if(data.member.canAnalyze)return <>{children}</>;
 return <main className="membership-shell"><PremiumThemeHeader/><a className="member-brand" href="/">Stock Lens Premium</a>
  <h1>我的會員</h1>{error&&<p role="alert">{error}</p>}<MemberDetails data={data}/><MemberNav/></main>;
}
export function MemberAccount(){
 const {data,loading,error}=useMemberProfile();
 if(!data)return <LoginScreen loading={loading} profileError={Boolean(error)}/>;
 return <main className="membership-shell"><PremiumThemeHeader/><a className="member-brand" href="/">Stock Lens Premium</a>
  <h1>我的</h1><MemberDetails data={data}/>{error&&<p role="alert">{error}</p>}<MemberNav/></main>;
}
