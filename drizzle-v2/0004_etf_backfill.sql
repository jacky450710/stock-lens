CREATE TABLE IF NOT EXISTS etf_source_status (etf_code TEXT PRIMARY KEY,adapter TEXT,mapping TEXT NOT NULL,payload TEXT NOT NULL,checked_at TEXT NOT NULL,last_success_at TEXT,next_retry TEXT);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS etf_retry_queue (etf_code TEXT PRIMARY KEY,target_date TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,next_retry TEXT,last_reason TEXT,status TEXT NOT NULL,updated_at TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS etf_retry_due ON etf_retry_queue(status,next_retry);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS etf_backfill_jobs (id TEXT PRIMARY KEY,lease_token TEXT NOT NULL,lease_until INTEGER NOT NULL,payload TEXT NOT NULL);
