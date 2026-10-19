// Offline generation from the existing synthetic-only QA fixture. No transport calls.
import {writeFileSync} from 'node:fs';
import {cdpHourFixture,PREVIEW_AS_OF} from '../preview/cdp-hour-fixtures';
import {hourlyIndicators} from '../lib/cdp-resonance';
import {summarizeCdpHour} from '../lib/cdp-hour-summary';
const {snapshot,reference}=cdpHourFixture('up');
const ma=hourlyIndicators(snapshot.bars).ma;
const summary=summarizeCdpHour(reference,snapshot,103,new Date(PREVIEW_AS_OF));
// No fake live-source attribution: the generated payload is display-only.
summary.source='synthetic-ui-only';
const chart={id:'2330',bars:snapshot.bars.map(b=>({...b,source:'synthetic-ui-only'})),analysis:{timeframe:'hour60',modeLabel:'合成示範 60 分 K',m5:ma.MA5,m10:ma.MA10,m20:ma.MA20,m60:ma.MA60}};
writeFileSync(new URL('./fixture.generated.json',import.meta.url),JSON.stringify({chart,summary},null,2)+'\n');
