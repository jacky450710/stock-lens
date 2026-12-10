import {LockedGate} from '@/components/member/member-portal';
import {YouTubeAnalysis} from '@/components/stock/youtube-analysis';
import {locked} from '@/lib/site-mode';

export const metadata={title:'YouTube 影音分析｜Stock Lens'};
export default function YouTubeAnalysisPage(){
 try{return locked()?<LockedGate><YouTubeAnalysis/></LockedGate>:<YouTubeAnalysis/>;}
 catch{return <main role="alert">目前無法確認網站模式，請稍後再試。</main>;}
}
