// Browser-only acceptance harness. Data is injected by CDP, never used by the App.
import {MarketHeatmap} from '@/components/stock/market-heatmap';
import {FundFlowMap} from '@/components/stock/fund-flow-map';
import {PremiumSevenSteps,PremiumCompanyBusiness} from './premium-seven-steps';
import {PremiumThemeHeader} from './premium-theme';
export function IndustryUI(){
 const qa=(window as any).__INDUSTRY_QA;
 return <main className="premium-preview premium-main premium-production"><PremiumThemeHeader/><p>本地合成驗收資料 · 非正式行情</p><div id="qa-seven"><PremiumSevenSteps data={qa.stock} preview/><PremiumCompanyBusiness data={qa.stock}/></div><div id="qa-heatmap"><MarketHeatmap snapshot={qa.heatmap} onPick={()=>{}}/></div><div id="qa-flow"><FundFlowMap {...qa.flow} onPick={()=>{}}/></div></main>;
}
