// Synthetic high-price layout fixtures, NOT 8996 market quotes.
import {fixtureSnapshot} from './premium-v28-fixture.mjs';
import {buildCdpResonance} from '../lib/cdp-resonance';
import {cdpLevels} from '../lib/decision-scoring';
export function mobileChartModel(scenario='dense'){
 const bars=fixtureSnapshot.bars.map(b=>({...b,symbol:'8996',open:b.open*50-657.5,high:b.high*50-657.5,low:b.low*50-657.5,close:b.close*50-657.5,volume:b.volume*2500,source:'EXPLICIT SYNTHETIC LAYOUT ONLY'}));
 const ohlc=scenario==='overlap'?{high:4342.5,low:4342.5,close:4342.5}:scenario==='upper'?{high:5000,low:4995,close:5000}:scenario==='lower'?{high:4000,low:3995,close:3995}:{high:4345,low:4340,close:4340};
 const levels=cdpLevels(ohlc);if(!levels)throw Error('INVALID_SYNTHETIC_CDP_FIXTURE');
 const reference={symbol:'8996',sourceTradeDate:'2026-10-13',applicableTradeDate:'2026-10-14',ohlc,levels,calculationVersion:'existing-cdp-hl2c-v1'};
 const snapshot={...fixtureSnapshot,symbol:'8996',source:'EXPLICIT SYNTHETIC LAYOUT ONLY',bars};
 return buildCdpResonance(reference,snapshot,new Date('2026-10-15T07:00:00Z'));
}
