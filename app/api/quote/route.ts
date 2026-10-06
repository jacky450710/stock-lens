import { marketSourceProxy } from "@/lib/market-source-proxy";
import { CLASSIFICATION_VERSION } from "@/lib/market-themes";
import { MARKET_RECORD_VERSION } from "@/lib/canonical-market";
import { readSnapshot } from "@/lib/server-snapshot";
import {officialDay,completeOfficialPrices} from '@/lib/official-daily';
import {latestCompletedDate,sourcePriority} from '@/lib/data-integrity';
import catalog from '@/lib/data/stocks.json';

type Quote = {
  id: string;
  price: number;
  previous: number | null;
  time: string;
  source: string;
  delayed: boolean;
  canonical?: boolean;
  tradeDate?: string;
  previousTradeDate?: string | null;
  changeUnavailable?: boolean;
};
const saved = new Map<string, { at: number; quote: Quote }>();
const pending = new Map<string, Promise<Quote>>();
const positive = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const headers = {
  Accept: "application/json,text/plain,*/*",
  "Accept-Language": "zh-TW,zh;q=0.9",
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
  Origin: "https://mis.twse.com.tw",
  Referer: "https://mis.twse.com.tw/stock/index.jsp",
};
async function read(url: string) {
  const r = await fetch(url, {
    cache: "no-store",
    headers,
    signal: AbortSignal.timeout(6000),
  });
  if (!r.ok) throw Error(`quote unavailable ${r.status}`);
  return r.json();
}
async function obtain(id: string): Promise<Quote> {
  const market=catalog.stocks.find(s=>s.id===id)?.market||'上市';
  const start=latestCompletedDate();
  for(let back=0;back<12;back++){
    const d=new Date(start+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-back);if([0,6].includes(d.getUTCDay()))continue;
    try{
      const rows=await officialDay(market,d.toISOString().slice(0,10)),row=rows.find(r=>r.symbol===id);
      if(!row)continue;
      const [r]=await completeOfficialPrices([row],market);
      if(r)return {id,price:r.close!,previous:r.previousClose,time:`${r.tradeDate}T13:30:00+08:00`,tradeDate:r.tradeDate,previousTradeDate:r.previousTradeDate,source:r.source,delayed:true,canonical:true,changeUnavailable:r.previousClose===null};
    }catch(e){if(!String(e).includes('NO_VALID_DATA'))break}
  }
  for (const channel of [`tse_${id}.tw`, `otc_${id}.tw`])
    try {
      const j = await read(
        `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${channel}&json=1&delay=0&_=${Date.now()}`,
      );
      for (const r of j.msgArray || []) {
        const price =
          positive(r.z) ?? positive(r.pz) ?? positive(r.o) ?? positive(r.y);
        if (r.c !== id || !price) continue;
        const time =
          /^\d{8}$/.test(r.d) && /^\d{2}:\d{2}:\d{2}$/.test(r.t)
            ? `${r.d.slice(0, 4)}-${r.d.slice(4, 6)}-${r.d.slice(6, 8)}T${r.t}+08:00`
            : "";
        if (!time || !Number.isFinite(Date.parse(time))) continue;
        return {
          id,
          price,
          previous: positive(r.y),
          time,
          source: "證交所盤中行情",
          delayed: false,
        };
      }
    } catch {}
  try {
    const j = await marketSourceProxy({ kind: "quote", id }, 7000);
    for (const r of j.msgArray || []) {
      const price =
        positive(r.z) ?? positive(r.pz) ?? positive(r.o) ?? positive(r.y);
      if (r.c !== id || !price) continue;
      const time =
        /^\d{8}$/.test(r.d) && /^\d{2}:\d{2}:\d{2}$/.test(r.t)
          ? `${r.d.slice(0, 4)}-${r.d.slice(4, 6)}-${r.d.slice(6, 8)}T${r.t}+08:00`
          : "";
      if (time)
        return {
          id,
          price,
          previous: positive(r.y),
          time,
          source: "證交所即時報價（備援通道）",
          delayed: false,
        };
    }
  } catch {}
  const alternatives = await Promise.allSettled(
    ["TW", "TWO"].map(async (market) => {
      let j;
      try {
        j = await read(
          `https://query1.finance.yahoo.com/v8/finance/chart/${id}.${market}?interval=1m&range=1d`,
        );
      } catch {
        j = await marketSourceProxy({ kind: "yahoo", id, market }, 8000);
      }
      const m = j.chart?.result?.[0]?.meta;
      if (
        m?.symbol !== `${id}.${market}` ||
        !positive(m.regularMarketPrice) ||
        !positive(m.regularMarketTime)
      )
        throw Error("no quote");
      return {
        id,
        price: m.regularMarketPrice,
        previous: positive(m.chartPreviousClose ?? m.previousClose),
        time: new Date(m.regularMarketTime * 1000).toISOString(),
        source: "Yahoo Finance 備援",
        delayed: true,
      };
    }),
  );
  const quotes = alternatives
    .flatMap((r) => (r.status === "fulfilled" ? [r.value] : []))
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  if (quotes.length) return quotes[0];
  throw Error("all sources unavailable");
}
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id") || "",
    headers = { "Cache-Control": "no-store" };
  if (!/^\d{4,6}$/.test(id))
    return Response.json({ error: "股號格式錯誤" }, { status: 400, headers });
  try {
    const snapshot = await readSnapshot<any>(
        `market-heatmap:${CLASSIFICATION_VERSION}:${MARKET_RECORD_VERSION}:freshness-v2`,
      ),
      record = snapshot?.data?.stocks?.find(
        (stock: any) => stock.symbol === id && stock.status === "valid",
      );
        if (record?.close && record?.previousTradeDate && record?.tradeDate)
      return Response.json(
        {
          id,
          price: Number(record.close),
          previous: Number(record.previousClose),
          change: Number(record.change),
          changePercent: Number(record.changePercent),
          tradeDate: record.tradeDate,
          previousTradeDate: record.previousTradeDate,
          changeUnavailable: false,
          time: `${record.tradeDate}T13:30:00+08:00`,
          source: record.source || "TWSE＋TPEx 官方日行情",
          delayed: true,
          canonical: true,
          checkedAt: new Date().toISOString(),
        },
        {
          headers: {
            "Cache-Control": "public, max-age=30, stale-while-revalidate=300",
          },
        },
      );
  } catch {}
  let hit = saved.get(id),
    failed = false;
  if (!hit || Date.now() - hit.at > (hit.quote.canonical?30000:3000)) {
    try {
      let task = pending.get(id);
      if (!task) {
        task = obtain(id);
        pending.set(id, task);
      }
      const quote = await task;
      if (!hit || (Date.parse(quote.time) >= Date.parse(hit.quote.time) && !(hit.quote.canonical&&sourcePriority(quote.source)<2))) {
        hit = { at: Date.now(), quote };
        saved.set(id, hit);
      }
      if (saved.size > 200) saved.delete(saved.keys().next().value!);
    } catch {
      failed = true;
    } finally {
      pending.delete(id);
    }
  }
  if (!hit)
    return Response.json(
      { error: "報價來源暫時無法連線，將自動重試" },
      { status: 503, headers },
    );
  return Response.json(
    { ...hit.quote, previous:hit.quote.canonical?hit.quote.previous:null,changeUnavailable:!hit.quote.canonical||hit.quote.previous===null,failed, checkedAt: new Date().toISOString() },
    { headers },
  );
}
