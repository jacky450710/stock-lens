export function sameMarketGeneration(a:any,b:any){
 if(!a||!b||a.date!==b.date)return false;
 if(a.officialRevision!==b.officialRevision)return false;
 return !!a.marketCoverage?.twse===!!b.marketCoverage?.twse && !!a.marketCoverage?.tpex===!!b.marketCoverage?.tpex;
}
// History adds analysis but cannot change the identity of displayed summary rows.
export function mergeMarketHistory(summary: any, history: any) {
  if (!summary) return history;
  if (!sameMarketGeneration(summary,history)) return summary;
  return {
    ...summary, ...history,
    rows: summary.rows,
    date: summary.date,
    marketDate: summary.marketDate,
    institutionalDate: summary.institutionalDate,
    tpexDate: summary.tpexDate,
    checkedAt: summary.checkedAt,
    fetchedAt: summary.fetchedAt,
    rawFetchedAt: summary.rawFetchedAt,
    dateValidation: summary.dateValidation,
  };
}
