/** Official institutional quantities are integer shares; 1 TWSE/TPEx lot = 1000 shares. */
export function assertInstitutionalShares(row:any){
 if(!['foreign','trust','dealer','total'].every(k=>Number.isSafeInteger(row[k])))throw Error('INSTITUTIONAL_SHARE_UNIT_INVALID');
 if(row.foreign+row.trust+row.dealer!==row.total)throw Error('INSTITUTIONAL_TOTAL_MISMATCH');
 for(const k of ['foreign','trust','dealer'])if(row[k+'Buy']!==undefined||row[k+'Sell']!==undefined){if(!Number.isSafeInteger(row[k+'Buy'])||!Number.isSafeInteger(row[k+'Sell'])||row[k+'Buy']<0||row[k+'Sell']<0||row[k+'Buy']-row[k+'Sell']!==row[k])throw Error('INSTITUTIONAL_BUY_SELL_MISMATCH');}
 return row;
}
export function institutionalLots(shares:unknown){return typeof shares==='number'&&Number.isSafeInteger(shares)?shares/1000:null;}
export function formatInstitutionalLotValue(lots:unknown){return typeof lots==='number'&&Number.isFinite(lots)?(Math.sign(lots)*Math.round(Math.abs(lots))||0).toLocaleString('zh-TW'):'—';}
export function formatInstitutionalShares(shares:unknown){const lots=institutionalLots(shares);return lots===null?'資料不足':`${lots>0?'+':''}${formatInstitutionalLotValue(lots)} 張`;}
