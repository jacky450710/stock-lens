CREATE TABLE IF NOT EXISTS stock_consistency_audits (
 id TEXT PRIMARY KEY,
 status TEXT NOT NULL,
 payload TEXT NOT NULL,
 updated_at INTEGER NOT NULL
);
