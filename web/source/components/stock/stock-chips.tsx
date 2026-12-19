'use client';
import {InstitutionalAnomalyPanel} from './institutional-anomaly-panel';
import {InstitutionalAmountChart} from './institutional-amount-chart';
import {StockMarginEstimateCard} from './stock-margin-estimate';
import type {StockMarginEstimate} from '@/lib/nas-institutional-reader';
import './stock-chips-compact.css';
import type {FlowAnalysis} from '@/lib/flow-analysis';
import {FlowPanel} from './flow-panel';
import {InstitutionalPeriods} from './fund-health-beta';
import {StockEtfEvidence} from './stock-research-panels';
import {PremiumInstitutionalChart} from '@/preview/premium-institutional';

type ChipsData={id?:string;market?:string;marginEstimate?:StockMarginEstimate;marginAvailability?:string;resolvedInstitutionalData?:{value?:{generationId?:string}};sharedInstitutional?:boolean;flowAnalysis?:FlowAnalysis;institutionalAnomaly?:unknown;resolvedEtfData?:unknown;etfHoldings?:unknown;etfHoldingCoverage?:unknown};
/** Both markets render the same resolved data with the same existing charts/cards. */
export function StockChips({data,marginFailed,institutionalDate}:{marginFailed?:boolean;data?:ChipsData|null;institutionalDate?:string|null}){
 const flow=data?.flowAnalysis;
 return <>
  {flow&&<><p className="dataset-date">法人資料日 {flow.displayDate||institutionalDate||'尚未公布'}</p><FlowPanel flow={flow} anomaly={data?.institutionalAnomaly} compact/></>}
  <InstitutionalAmountChart data={data}/>
  {data?.id&&/^[1-9]\d{3}$/.test(data.id)&&<StockMarginEstimateCard key={data.id} data={data.marginEstimate} availability={marginFailed?'unavailable':data.marginAvailability} market={data.market}/>}
  {flow&&<details className="chips-observation"><summary>籌碼判讀與5日累計</summary><p>{flow.headline} · {flow.advice}</p><InstitutionalAnomalyPanel anomaly={data?.institutionalAnomaly}/><p>近5日累計：{flow.rolling===null?'部分期間':(flow.rolling/1000).toLocaleString('zh-TW')+' 張'} · 行情 {flow.quoteDate}／法人 {flow.displayDate}</p></details>}
  <details className="chips-observation"><summary>原張數分組趨勢圖</summary><div className="midnight-institutional"><PremiumInstitutionalChart data={data}/></div></details>
  {flow&&<><p className="dataset-date">法人資料 {flow.displayDate}</p><InstitutionalPeriods symbol={data?.id} flow={flow} publication={data?.resolvedInstitutionalData?.value?.generationId} cacheManaged/></>}
  <StockEtfEvidence data={data?.resolvedEtfData} holdings={data?.etfHoldings} coverage={data?.etfHoldingCoverage}/>
 </>;
}
