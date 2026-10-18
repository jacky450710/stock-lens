// Explicit synthetic layout data only; no official prices.
import {fixtureSnapshot} from './premium-v28-fixture.mjs';
import {buildCdpResonance} from '../lib/cdp-resonance';import {cdpLevels} from '../lib/decision-scoring';
export function compactSnapshot(symbol='8996'){
 const scale=symbol==='8996'?50:1,offset=symbol==='8996'?-657.5:25;
 return {...fixtureSnapshot,symbol,source:'EXPLICIT SYNTHETIC LAYOUT ONLY',bars:fixtureSnapshot.bars.map(b=>({...b,symbol,open:b.open*scale+offset,high:b.high*scale+offset,low:b.low*scale+offset,close:b.close*scale+offset,volume:b.volume*2500,source:'EXPLICIT SYNTHETIC LAYOUT ONLY'}))};
}
export function compactModel(scenario='dense',symbol='8996'){
 const snapshot=compactSnapshot(symbol),base=symbol==='8996'?4342.5:125;
 const ohlc=scenario==='overlap'?{high:base,low:base,close:base}:scenario==='upper'?{high:base*1.1,low:base*1.1-1,close:base*1.1}:scenario==='lower'?{high:base*.9,low:base*.9-1,close:base*.9-1}:symbol==='8996'?{high:4345,low:4340,close:4340}:{high:125.1,low:124.9,close:125};
 const levels=cdpLevels(ohlc);if(!levels)throw Error('INVALID_SYNTHETIC_FIXTURE');
 return buildCdpResonance({symbol,sourceTradeDate:'2026-10-13',applicableTradeDate:'2026-10-14',ohlc,levels,calculationVersion:'existing-cdp-hl2c-v1'},snapshot,new Date('2026-10-15T07:00:00Z'));
}
