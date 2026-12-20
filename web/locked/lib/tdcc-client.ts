'use client';

import {useEffect, useState} from 'react';
import {parseTdccHistory, type TdccWeek} from './tdcc-holdings';

const cache = new Map<string, {expires: number; history: TdccWeek[]}>();

export function useTdccHistory(symbol: string, active: boolean, scope: string) {
  const key = scope + ':' + symbol;
  const [result, setResult] = useState<{key: string; history: TdccWeek[] | null} | null>(null);
  useEffect(() => {
    if (!active || !symbol) return;
    const cached = cache.get(key);
    if (cached && cached.expires > Date.now()) {
      setResult({key, history: cached.history});
      return;
    }
    setResult(null);
    const controller = new AbortController();
    let cancelled = false;
    const timer = setTimeout(() => controller.abort(), 8000);
    void (async () => {
      let history: TdccWeek[] | null = null;
      try {
        const response = await fetch('/api/tdcc?symbol=' + encodeURIComponent(symbol), {signal: controller.signal});
        if (response.ok) history = parseTdccHistory(await response.json(), symbol);
      } catch {
        // This optional publication can be unavailable without affecting price data.
      } finally {
        clearTimeout(timer);
      }
      if (cancelled) return;
      if (history?.length) {
        if (cache.size >= 48) cache.delete(cache.keys().next().value!);
        cache.set(key, {history, expires: Date.now() + 3_600_000});
      }
      setResult({key, history});
    })();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [active, key, symbol]);
  return {history: result?.key === key ? result.history : null, loading: active && result?.key !== key};
}
