/** Honor the already approved contract + fallback opt-in. An explicit new switch=0 still overrides. */
export function intradayLiveEnabled(vars:Record<string,unknown>){return vars.INTRADAY_FUGLE_CONTRACT==='lots-start-regular-v1'&&(vars.MARKET_INTRADAY_LIVE_ENABLED==='1'||vars.MARKET_INTRADAY_LIVE_ENABLED===undefined&&vars.INTRADAY_FUGLE_FALLBACK==='1');}
