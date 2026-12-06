import {StockHome} from '@/components/stock/stock-home';
import {LockedGate} from '@/components/member/member-portal';
import {locked} from '@/lib/site-mode';
export default function Home(){try{locked();return <LockedGate><StockHome memberNavigation/></LockedGate>}catch{return <main role="alert">網站模式設定異常，會員功能暫時停用。</main>}}
