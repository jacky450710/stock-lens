// Delete only retired Stock Lens keys. Never parse or migrate a legacy credential.
export function retireBrowserCaches(){
 for(const name of ['localStorage','sessionStorage'] as const){
  try{
   const store=window[name];
   for(const key of [
    'stock-lens-supabase-session','stock-lens-settled-dashboard-v92',
    'stock-lens-market-flow-v35-anomaly-v2','stock-lens-market-flow-at-v24-freshness-v2',
    'stock-lens-market-history-v36-leaders-v2','stock-lens-market-heatmap-v72-main-otc',
    'stock-lens:view:smart-results','stock-lens:view:line-watch-results',
    'stock-lens:view:ranking-query','stock-lens:view:stock-pool',
   ])store.removeItem(key);
   for(let i=store.length-1;i>=0;i--){
    const key=store.key(i);
    if(key?.startsWith('stock-lens-public-cache:')||key?.startsWith('stock-lens:decision:'))store.removeItem(key);
   }
  }catch{/* Private browsing may block either storage independently. */}
 }
}
