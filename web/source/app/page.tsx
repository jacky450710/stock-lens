import {StockHome} from '@/components/stock/stock-home';
import {LockedGate} from '@/components/member/member-portal';
import {locked} from '@/lib/site-mode';
export default function Home(){return locked()?<LockedGate><StockHome memberNavigation/></LockedGate>:<StockHome/>}
