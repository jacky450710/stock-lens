/** Classification evidence, not an entitlement to bypass the price gate.
 * Exchange instrument-master verification is still required for ambiguous codes.
 */
export function securityScope(symbol:string,name:string) {
  if(/^[1-9]\d{3}$/.test(symbol)) return 'ordinary-equity';
  if(/^00\d{2,4}[A-Z]?$/.test(symbol)) return 'fund-code-family';
  if(/^010\d{2}[A-Z0-9]$/.test(symbol)) return 'reit-code-family';
  if(/^020\d{2}[A-Z0-9]$/.test(symbol)) return 'etn-code-family';
  if(/^[1-9]\d{3}[A-Z][A-Z0-9]?$/.test(symbol)&&name.includes('特')) return 'preferred-name-and-code';
  return 'unverified-security-type';
}

export function excludedSymbolEvidence(fields:string[],raw:unknown[][]) {
  const symbolIndex=fields.indexOf('證券代號'),nameIndex=fields.indexOf('證券名稱');
  if(symbolIndex<0||nameIndex<0) throw Error('OFFICIAL_HEADER_MISSING');
  return raw.flatMap(row=>{
    const symbol=String(row[symbolIndex]??'').trim(),name=String(row[nameIndex]??'').trim();
    if(/^\d{4,6}$/.test(symbol)) return [];
    return [{symbol,securityType:securityScope(symbol,name),reason:'CANONICAL_SYMBOL_UNSUPPORTED'}];
  });
}
