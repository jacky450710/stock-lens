import {PremiumThemeHeader} from '../../preview/premium-theme';
import {headers} from 'next/headers';
import {requireAdmin} from '@/lib/membership';
import {AdminPanel} from '@/components/member/admin-panel';
export const dynamic='force-dynamic';
export default async function Admin(){try{await requireAdmin(new Request('https://locked.local/admin',{headers:await headers()}));return <AdminPanel/>}catch{return <main className="membership-shell"><PremiumThemeHeader/><h1>管理員專用</h1><p>請使用具有管理權限的會員帳號登入。</p><a href="/account">登入 / 我的會員</a></main>}}
