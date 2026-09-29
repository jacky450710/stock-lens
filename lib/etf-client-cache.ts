'use client';
import { verified, type EtfData, type EtfSymbol } from './etf-view';

const lifetime = 15 * 60_000;
const entries = new Map<EtfSymbol, { data: EtfData; at: number }>();
const pending = new Map<EtfSymbol, Promise<EtfData>>();
const rechecked = new Map<EtfSymbol, number>();

export function peekEtfFlow(symbol: EtfSymbol): EtfData | null {
  const hit = entries.get(symbol);
  return hit && Date.now() - hit.at < lifetime ? hit.data : null;
}

async function read(symbol: EtfSymbol, refresh: boolean): Promise<EtfData> {
  const response = await fetch(`/api/etf-flow?symbol=${symbol}${refresh ? '&refresh=1' : ''}`, { cache: 'no-store' });
  const data = await response.json() as EtfData & { cacheStatus?: string };
  if (!response.ok || !verified(data) || data.fund.id !== symbol) throw Error('ETF 完整持股資料尚未驗證');
  entries.set(symbol, { data, at: Date.now() });
  if (!refresh && data.cacheStatus === 'snapshot' && Date.now() - (rechecked.get(symbol) ?? 0) >= lifetime) {
    rechecked.set(symbol, Date.now());
    // The verified snapshot is already available to render; source revalidation cannot block it.
    window.setTimeout(() => { void getEtfFlow(symbol, true).catch(() => {}); }, 0);
  }
  return data;
}

export function getEtfFlow(symbol: EtfSymbol, refresh = false): Promise<EtfData> {
  if (!refresh) {
    const hit = peekEtfFlow(symbol);
    if (hit) return Promise.resolve(hit);
  }
  const existing = pending.get(symbol);
  if (existing) return existing;
  const task = read(symbol, refresh).finally(() => pending.delete(symbol));
  pending.set(symbol, task);
  return task;
}
