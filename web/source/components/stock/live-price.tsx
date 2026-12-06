"use client";
import { useEffect, useState } from "react";
import {withDailyChange} from '@/lib/daily-change';
import {stockPriceLimit} from '@/lib/stock-price-limit';
import {formatPrice} from '@/lib/price-format';
import {marketMovement,marketMovementClass} from '@/lib/market-movement';
import {quotePollDelay} from '@/lib/live-market';
type LimitState = "up" | "down" | null;
const taipeiPollDelay=quotePollDelay;
export function LivePrice({
  id,
  fallback,
  resolvedQuote,
  onLimitState,
  onQuote,
}: {
  id: string;
  fallback: any;
  resolvedQuote?: any;
  change?: number;
  pct?: number;
  onQuote?: (quote:any)=>void;
  onLimitState?: (state: LimitState) => void;
}) {
  const [receivedQuote, setQuote] = useState<any>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let stopped = false,
      timer: ReturnType<typeof setTimeout>,
      controller: AbortController | null = null;
    setQuote(null);
    onQuote?.(null);
    setError("");
    async function update(refresh=false) {
      if (stopped) return;
      if (document.hidden) {
        timer = setTimeout(update, 30000);
        return;
      }
      controller = new AbortController();
      try {
        const r = await fetch(`/api/quote?id=${encodeURIComponent(id)}${refresh?"&refresh=1":""}`, {
            cache: "no-store",
            signal: controller.signal,
          }),
          q = await r.json();
        if (!r.ok) throw Error(q.error);
        if (!stopped) {
          setQuote(q);
          onQuote?.(q);
          setError(q.failed ? "報價連線中斷，保留最後成交價" : "");
        }
      } catch (e: any) {
        if (!stopped && e.name !== "AbortError")
          setError("報價暫時無法更新，將自動重試");
      }
      if (!stopped) timer = setTimeout(()=>update(true), !refresh ? 0 : taipeiPollDelay());
    }
    if (id) update();
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller?.abort();
    };
  }, [id,onQuote]);
  const quote=resolvedQuote??null,reference=fallback?.date===quote?.tradeDate?fallback:null,display=withDailyChange(quote?{...quote,previous:quote.previous??reference?.previousClose??reference?.previous,previousClose:quote.previousClose??reference?.previousClose,previousTradeDate:quote.previousTradeDate??reference?.previousTradeDate,changeComparisonOnly:quote.changeComparisonOnly??reference?.changeComparisonOnly}:fallback),price=display?.price??display?.close,movement=marketMovement(display,true),diff=movement.change,percent=movement.percent,movementClass=marketMovementClass(movement.direction);
  const format=(n:any)=>formatPrice(n,id),percentFormat=(n:any)=>typeof n==='number'?n.toLocaleString('zh-TW',{maximumFractionDigits:2}):'—';
  const limit=display?.changeComparisonOnly?null:stockPriceLimit({...quote,symbol:id,price,previous:display?.previous});
  useEffect(() => onLimitState?.(limit), [limit, onLimitState]);
  const time = (value: string) =>
    new Date(value).toLocaleTimeString("zh-TW", {
      timeZone: "Asia/Taipei",
      hour12: false,
    });
  const checked = quote?.checkedAt ? time(quote.checkedAt) : "";
  const status = quote?.canonical
    ? `官方同日行情快照 ${quote.tradeDate}`
    : quote?.delayed
      ? "Yahoo 延遲備援（可能約 20 分鐘）"
      : quote?.failed
        ? "官方行情暫時中斷，保留最後成交"
        : quote?.source==='TPEx MIS'?"上櫃盤中行情":"上市盤中行情";
  return (
    <>
      <div className="live-price-row">
        <div className={"price " + movementClass}>
          {format(price)}
          <span>TWD</span>
        </div>
        {limit && (
          <b
            className={
              "limit-badge " +
              (limit === "up" ? "limit-up-badge" : "limit-down-badge")
            }
          >
            {limit === "up" ? "漲停" : "跌停"}
          </b>
        )}
      </div>
      <div className={"change " + movementClass}>
        {diff===null?'漲跌資料暫無資料':`${format(diff)} (${percentFormat(percent)}%)`}
      </div>
      {display?.changeComparisonOnly&&<small className="quote-date">歷史收盤比較{display.previousTradeDate?`（${display.previousTradeDate}）`:""}，非官方當日漲跌幅</small>}
      <div className="quote-date">
        {quote
          ? `最後成交 ${new Date(quote.time).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false })}`
          : fallback
            ? `日線價格 ${fallback.date} · 正在取得最新報價`
            : "請使用上方搜尋列"}
      </div>
      {id && (
        <p className="quote-date quote-status" role="status">
          {error ||
            (quote
              ? `${status}${checked ? ` · 最近檢查 ${checked}` : ""} · ${taipeiPollDelay() === 10000 ? "盤中每 10 秒" : "非盤中每 30 秒"}`
              : "正在連接報價來源…")}
        </p>
      )}
      <small>
        最後成交時間不等於查詢時間；鎖漲跌停或暫無撮合時，成交時間可能較早。日
        K、技術分析及法人籌碼依各區塊標示的資料日判讀。
      </small>
    </>
  );
}
