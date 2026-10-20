import {env} from 'cloudflare:workers';
// The public data path reads configuration only; it never loads member records.
export const locked=()=> (env as any).STOCK_LENS_MODE==='locked';

/** Server runtime configuration access for the dedicated market Reader. */
export function marketReaderEnvironment(){return env as unknown as Record<string,unknown>;}
