"use client";
import { useEffect, useMemo, useState } from "react";
type LimitState = "up" | "down" | null;
function tick(price: number) {
  return price < 10
    ? 0.01
    : price < 50
      ? 0.05
      : price < 100
        ? 0.1
        : price < 500
          ? 0.5
          : price < 1000
            ? 1
            : 5;
}
function limitPrice(previous: number, direction: "up" | "down") {
  const raw = previous * (direction === "up" ? 1.1 : 0.9),
    step = tick(raw);
  return Number(
    (
      (direction === "up"
        ? Math.floor(raw / step + 1e-8)
        : Math.ceil(raw / step - 1e-8)) * step
    ).toFixed(2),
  );
}
function detectLimit(
  price: number | null,
  previous: number | null,
): LimitState {
  if (!price || !previous) return null;
  const tolerance = tick(price) / 10;
  if (Math.abs(price - limitPrice(previous, "up")) < tolerance) return "up";
  if (Math.abs(price - limitPrice(previous, "down")) < tolerance) return "down";
  return null;
}
function taipeiPollDelay() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const value = (type: string) =>
    parts.find((p) => p.type === type)?.value || "";
  const minutes = Number(value("hour")) * 60 + Number(value("minute"));
  return !["Sat", "Sun"].includes(value("weekday")) &&
    minutes >= 535 &&
    minutes <= 820
    ? 5000
    : 30000;
}
export function LivePrice({
  id,
  fallback,
  onLimitState,
}: {
  id: string;
  fallback: any;
  change?: number;
  pct?: number;
  onLimitState?: (state: LimitState) => void;
}) {
  const [quote, setQuote] = useState<any>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let stopped = false,
      timer: ReturnType<typeof setTimeout>,
      controller: AbortController | null = null;
    setQuote(null);
    setError("");
    async function update() {
      if (stopped) return;
      if (document.hidden) {
        timer = setTimeout(update, 30000);
        return;
      }
      controller = new AbortController();
      try {
        const r = await fetch(`/api/quote?id=${encodeURIComponent(id)}`, {
            cache: "no-store",
            signal: controller.signal,
          }),
          q = await r.json();
        if (!r.ok) throw Error(q.error);
        if (!stopped) {
          setQuote(q);
          setError(q.failed ? "報價連線中斷，保留最後成交價" : "");
        }
      } catch (e: any) {
        if (!stopped && e.name !== "AbortError")
          setError("報價暫時無法更新，將自動重試");
      }
      if (!stopped) timer = setTimeout(update, taipeiPollDelay());
    }
    if (id) update();
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller?.abort();
    };
  }, [id]);
  const price = quote?.price ?? fallback?.close,
    diff = quote
      ? quote.previous
        ? quote.price - quote.previous
        : null
      : fallback?.previousTradeDate ? fallback.change : null,
    percent = quote
      ? quote.previous
        ? (diff / quote.previous) * 100
        : null
      : fallback?.previousTradeDate ? fallback.changePercent : null;
  const format = (n: any) =>
    typeof n === "number" && Number.isFinite(n)
      ? n.toLocaleString("zh-TW", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
      : "—";
  const limit = useMemo(
    () => detectLimit(price, quote?.previous ?? null),
    [price, quote?.previous],
  );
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
        : "證交所盤中行情";
  return (
    <>
      <div className="live-price-row">
        <div className={"price " + (diff === null ? "" : diff >= 0 ? "red" : "green")}>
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
      <div className={"change " + (diff === null ? "" : diff >= 0 ? "red" : "green")}>
        {diff===null?'漲跌資料暫無資料':`${format(diff)} (${format(percent)}%)`}
      </div>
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
              ? `${status}${checked ? ` · 最近檢查 ${checked}` : ""} · ${taipeiPollDelay() === 5000 ? "盤中每 5 秒" : "非盤中每 30 秒"}`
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
