import {StockHome} from '@/components/stock/stock-home';
import {LockedGate} from '@/components/member/member-portal';
export default function Home(){return <LockedGate><StockHome memberNavigation/></LockedGate>}
