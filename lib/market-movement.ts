/** Presentation only. Never repairs, publishes, or changes a trusted quote. */
export type MarketDirection = 'up' | 'down' | 'flat' | 'unavailable' | 'inconsistent';
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export function marketMovement(quote: any, validated = true) {
 const issues: string[] = [];
 const close = quote?.close ?? quote?.price, previous = quote?.previousClose ?? quote?.previous;
 let change = quote?.change, percent = quote?.changePct ?? quote?.changePercent;
 if (!validated || !quote || quote.changeUnavailable || quote.validation?.valid === false || quote.validation?.publicationFailed || !finite(close) || close <= 0)
  return {direction: 'unavailable' as MarketDirection, change: null, percent: null, issues};
 if (finite(previous) && previous > 0) {
  const calculated = close - previous;
  if (finite(change) && Math.abs(change - calculated) > .011) issues.push('PRICE_CHANGE_REFERENCE_CONFLICT');
  if (!finite(change)) change = calculated;
  if (!finite(percent)) percent = calculated / previous * 100;
 }
 if (finite(change) && finite(percent) && Math.sign(change) !== Math.sign(percent)) issues.push('PRICE_MOVEMENT_DIRECTION_CONFLICT');
 if (issues.length) return {direction: 'inconsistent' as MarketDirection, change: finite(change) ? change : null, percent: finite(percent) ? percent : null, issues};
 return {direction: (!finite(change) ? 'unavailable' : change > 0 ? 'up' : change < 0 ? 'down' : 'flat') as MarketDirection, change: finite(change) ? change : null, percent: finite(percent) ? percent : null, issues};
}
export const marketMovementClass = (direction: MarketDirection) => direction === 'up' ? 'price-up' : direction === 'down' ? 'price-down' : 'price-flat';
