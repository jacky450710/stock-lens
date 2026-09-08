import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './load-ts.mjs';
const {parseTpex,parseTwseT86,toChipRows}=await loadTS('lib/institutional.ts');
test('TPEx official English keys normalize to common schema',()=>{const rows=parseTpex([{'Date':'1150907','SecuritiesCompanyCode':'8299','CompanyName':'群聯','Foreign Investors include Mainland Area Investors (Foreign Dealers excluded)-Difference':'1000','SecuritiesInvestmentTrustCompanies-Difference':'-200','Dealers-Difference':'300','TotalDifference':'1100'}]);assert.equal(rows[0].date,'2026-09-07');assert.equal(rows[0].total,1100);assert.equal(rows[0].market,'上櫃');assert.equal(toChipRows(rows,'8299').length,5)});
test('TWSE T86 parsing follows field names instead of fragile fixed columns',()=>{const j={date:'20260907',fields:['證券代號','證券名稱','投信買賣超股數','三大法人買賣超股數','自營商買賣超股數','外陸資買賣超股數(不含外資自營商)'],data:[['8996','高力','200','1600','300','1100']]};const r=parseTwseT86(j)[0];assert.equal(r.id,'8996');assert.equal(r.foreign,1100);assert.equal(r.trust,200);assert.equal(r.dealer,300);assert.equal(r.total,1600)});
