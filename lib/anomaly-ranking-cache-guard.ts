import type { AnomalyRankingRow } from './anomaly-intelligence-ranking-v1.ts';

export type UiAnomalyRanking = {
  status:'READY'|'DATE_MISMATCH';dataDate:string;priceDataDate:string;
  institutionalSource:string;etfSource:string;
  buyCount:number;sellCount:number;
  abnormalBuy:AnomalyRankingRow[];abnormalSell:AnomalyRankingRow[];
  trustBuy:AnomalyRankingRow[];trustSell:AnomalyRankingRow[];
};

export function matchingRankingDates(dataset:UiAnomalyRanking|null,institutionalDate:string|null,marketDate:string|null):boolean{
  return !!dataset&&dataset.status==='READY'&&!!institutionalDate&&
    dataset.dataDate===institutionalDate&&dataset.priceDataDate===marketDate&&
    institutionalDate===marketDate&&
    Array.isArray(dataset.abnormalBuy)&&Array.isArray(dataset.abnormalSell)&&
    Array.isArray(dataset.trustBuy)&&Array.isArray(dataset.trustSell)&&
    Number.isInteger(dataset.buyCount)&&Number.isInteger(dataset.sellCount)&&
    dataset.buyCount>=dataset.abnormalBuy.length&&dataset.sellCount>=dataset.abnormalSell.length&&
    [...dataset.abnormalBuy,...dataset.abnormalSell,...dataset.trustBuy,...dataset.trustSell]
      .every(row=>row.priceDataDate===marketDate&&row.institutionalDataDate===institutionalDate);
}
