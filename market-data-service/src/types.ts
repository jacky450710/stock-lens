// Minimal structural types: no runtime dependency and no production bindings.
export interface D1Result<T = Record<string, unknown>> {
  results: T[]; success: boolean;
  meta: { changes?: number; rows_read?: number; rows_written?: number; duration?: number };
}
export interface Statement {
  bind(...values: unknown[]): Statement;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  run(): Promise<D1Result>;
}
export interface Database { prepare(sql: string): Statement; batch(statements: Statement[]): Promise<D1Result[]> }
export interface Env {
  MARKET_DB: Database;
  SERVICE_ENABLED?: string; ALLOW_FIXTURES?: string; ALLOW_OFFICIAL_FETCH?: string;
  ADMIN_KEY?: string; READER_KEY?: string; UPDATER_KEY?: string;
  CI_READER_KEY?: string; CI_UPDATER_KEY?: string; CI_ACCESS_UNTIL?: string;
  TEST_SCHEDULE_ENABLED?: string;
  TEST_SCHEDULE_UNTIL?: string;
  DAILY_UPDATE_ENABLED?: string;
  DATASET_ENGINE_ENABLED?: string; ENGINE_SCHEDULE_ENABLED?: string;
}
export type Provenance = 'official' | 'fixture';
export type Job = {
  id: string; request_hash: string; version_id: string; trade_date: string; provenance: Provenance;
  stage: string; total_items: number; cursor: number; processed_items: number;
  excluded_items: number; filtered_items: number; chain: string;
  verify_cursor: number; verify_chain: string; lease_token: string | null; lease_until: number;
  last_error: string | null; last_metrics: string | null; created_at: string; updated_at: string;
};
