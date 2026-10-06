import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {loadTS} from './load-ts.mjs';

const {classifyStock,verifiedClassifications,CLASSIFICATION_VERSION}=await loadTS('lib/market-themes.ts');
const catalog=JSON.parse(fs.readFileSync('lib/data/stocks.json','utf8')).stocks;

test('audits at least 100 exact-symbol classifications across listed and OTC stocks',()=>{
 const ids=Object.keys(verifiedClassifications),known=new Map(catalog.map(s=>[s.id,s]));
 assert.ok(ids.length>=100);assert.ok(ids.every(id=>known.has(id)));
 const markets=new Set(ids.map(id=>known.get(id).market));assert.ok(markets.has('上市'));assert.ok(markets.has('上櫃'));
 assert.equal(CLASSIFICATION_VERSION,'2026-09-13-v3');
});

test('regression coverage includes every priority supply-chain sector',()=>{
 const values=Object.values(verifiedClassifications),has=(text)=>values.some(v=>`${v.primarySector}/${v.theme}/${v.subSector}/${v.tags.join('/')}`.includes(text));
 for(const sector of ['記憶體','PCB','AI Server','液冷','生技','離岸風電','重電','金融','航運','半導體設備'])assert.ok(has(sector),`missing ${sector}`);
});

test('reported mapping failures resolve through the same exact-key pipeline',()=>{
 assert.deepEqual(['8021','6139','6446','6589','2072'].map(id=>classifyStock(id,{}).primarySector),['PCB與材料','半導體','生技醫療','生技醫療','電力與能源']);
});

test('MOPS codes after 20 are no longer shifted and allow broad industry only until detailed evidence exists',()=>{
 assert.equal(classifyStock('9999',{'產業別':'22'}).primarySector,'生技醫療');
 assert.equal(classifyStock('9999',{'產業別':'35'}).primarySector,'綠能環保');
 assert.equal(classifyStock('9999',{'產業別':'22'}).classificationConfidence,'Medium');
 assert.equal(classifyStock('9999',{'產業別':'22'}).subSector,'待分類');
});

test('company name and ambiguous multi-theme business text never force a classification',()=>{
 assert.equal(classifyStock('9999',{'公司名稱':'液冷新藥AI伺服器股份有限公司','產業別':'20'}).classificationConfidence,'Low');
 assert.equal(classifyStock('9999',{'主要經營業務':'記憶體模組及AI伺服器','產業別':'20'}).classificationConfidence,'Low');
});

test('unique strict business phrase is medium confidence and levels are not duplicated',()=>{
 const c=classifyStock('9999',{'主要經營業務':'高頻高速銅箔基板之生產與銷售'});assert.equal(c.classificationConfidence,'Medium');assert.deepEqual([c.primarySector,c.theme,c.subSector],['PCB與材料','PCB材料','待分類']);assert.equal(new Set([c.primarySector,c.theme,c.subSector]).size,3);
});
