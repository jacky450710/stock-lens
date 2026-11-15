import {stockPriceLimit,priceLimitClass,priceLimitLabel,type StockLimitQuote} from '@/lib/stock-price-limit';
export function PriceLimitBadge({quote}:{quote:StockLimitQuote|null|undefined}){const state=stockPriceLimit(quote);return state?<span className={priceLimitClass(state)} aria-label={priceLimitLabel(state)}>{priceLimitLabel(state)}</span>:null;}
