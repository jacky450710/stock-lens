import {AsyncLocalStorage} from 'node:async_hooks';
import {marketReaderEnvironment} from './site-mode';

type Schedule = (task: Promise<unknown>) => void;
const admission = new AsyncLocalStorage<{publicRead: boolean; schedule?: Schedule}>();

export function withMarketEdgeAdmission<T>(publicRead: boolean, schedule: Schedule | undefined, run: () => T): T {
  return admission.run({publicRead, schedule}, run);
}

export function marketEdgeCache(): Cache | undefined {
  if (marketReaderEnvironment().STOCK_LENS_MODE !== 'unlocked' || admission.getStore()?.publicRead === false) return;
  return (globalThis.caches as (CacheStorage & {default?: Cache}) | undefined)?.default;
}

/** Keep response delivery independent of Cache API writes on Pages. */
export async function storeMarketEdge(task: Promise<unknown>): Promise<void> {
  const safe = task.catch(() => {});
  const schedule = admission.getStore()?.schedule;
  if (schedule) schedule(safe);
  else await safe;
}
