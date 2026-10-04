// History adds analysis but cannot change the identity of displayed summary rows.
export function mergeMarketHistory(summary: any, history: any) {
  if (!summary) return history;
  if (!history || summary.date !== history.date) return summary;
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
