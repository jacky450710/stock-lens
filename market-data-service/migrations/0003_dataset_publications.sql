-- Additive TEST schema candidate only. Never auto-applied by Worker startup/deploy.
-- Existing TWSE publications/quotes remain unchanged.
CREATE TABLE dataset_versions (
 id TEXT PRIMARY KEY, dataset TEXT NOT NULL CHECK(dataset IN ('TPEx:price','TWSE:institutional','TPEx:institutional')),
 trade_date TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('staging','sealed','published')),
 metadata TEXT NOT NULL CHECK(json_valid(metadata)), record_count INTEGER NOT NULL DEFAULT 0,
 root_hash TEXT, created_at TEXT NOT NULL, published_at TEXT
);
CREATE TABLE dataset_records (
 version_id TEXT NOT NULL REFERENCES dataset_versions(id), symbol TEXT NOT NULL, ordinal INTEGER NOT NULL,
 payload TEXT NOT NULL CHECK(json_valid(payload)), sha256 TEXT NOT NULL CHECK(length(sha256)=64),
 PRIMARY KEY(version_id,symbol), UNIQUE(version_id,ordinal)
);
CREATE TABLE dataset_jobs (
 id TEXT PRIMARY KEY, version_id TEXT NOT NULL UNIQUE REFERENCES dataset_versions(id), dataset TEXT NOT NULL, trade_date TEXT NOT NULL,
 stage TEXT NOT NULL CHECK(stage IN ('fetch','write','verify','publish','complete','failed')),
 raw_json TEXT CHECK(raw_json IS NULL OR json_valid(raw_json)), cursor INTEGER NOT NULL DEFAULT 0,
 total_items INTEGER NOT NULL DEFAULT 0, chain TEXT NOT NULL, verify_cursor INTEGER NOT NULL DEFAULT 0, verify_chain TEXT NOT NULL,
 fetch_attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at INTEGER NOT NULL DEFAULT 0,
 lease_token TEXT, lease_until INTEGER NOT NULL DEFAULT 0, last_error TEXT,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, completed_at TEXT,
 UNIQUE(dataset,trade_date)
);
CREATE TABLE dataset_publications (
 dataset TEXT NOT NULL, trade_date TEXT NOT NULL, version_id TEXT NOT NULL UNIQUE REFERENCES dataset_versions(id),
 PRIMARY KEY(dataset,trade_date)
);
CREATE TABLE engine_state (id INTEGER PRIMARY KEY CHECK(id=1), cursor INTEGER NOT NULL);
CREATE TRIGGER dataset_record_no_update BEFORE UPDATE ON dataset_records BEGIN SELECT RAISE(ABORT,'DATASET_IMMUTABLE'); END;
CREATE TRIGGER dataset_record_staging BEFORE INSERT ON dataset_records
WHEN (SELECT status FROM dataset_versions WHERE id=NEW.version_id)<>'staging'
BEGIN SELECT RAISE(ABORT,'DATASET_SEALED'); END;
CREATE TRIGGER dataset_record_no_delete BEFORE DELETE ON dataset_records
WHEN (SELECT status FROM dataset_versions WHERE id=OLD.version_id)<>'staging'
BEGIN SELECT RAISE(ABORT,'DATASET_IMMUTABLE'); END;
CREATE TRIGGER dataset_version_no_replace BEFORE INSERT ON dataset_versions
WHEN EXISTS(SELECT 1 FROM dataset_versions WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'DATASET_IMMUTABLE'); END;
CREATE TRIGGER dataset_version_no_delete BEFORE DELETE ON dataset_versions BEGIN SELECT RAISE(ABORT,'DATASET_IMMUTABLE'); END;
CREATE TRIGGER dataset_version_transition BEFORE UPDATE ON dataset_versions
WHEN OLD.status<>'staging' AND NOT (
 OLD.status='sealed' AND NEW.status='published' AND NEW.id=OLD.id AND NEW.dataset=OLD.dataset AND NEW.trade_date=OLD.trade_date
 AND NEW.metadata=OLD.metadata AND NEW.record_count=OLD.record_count AND NEW.root_hash=OLD.root_hash
 AND NEW.created_at=OLD.created_at AND NEW.published_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'DATASET_IMMUTABLE'); END;
CREATE TRIGGER dataset_publication_no_update BEFORE UPDATE ON dataset_publications BEGIN SELECT RAISE(ABORT,'PUBLICATION_IMMUTABLE'); END;
CREATE TRIGGER dataset_publication_no_delete BEFORE DELETE ON dataset_publications BEGIN SELECT RAISE(ABORT,'PUBLICATION_IMMUTABLE'); END;
CREATE TRIGGER dataset_publication_no_replace BEFORE INSERT ON dataset_publications
WHEN EXISTS(SELECT 1 FROM dataset_publications WHERE dataset=NEW.dataset AND trade_date=NEW.trade_date)
BEGIN SELECT RAISE(ABORT,'PUBLICATION_IMMUTABLE'); END;
CREATE TRIGGER dataset_publication_gate BEFORE INSERT ON dataset_publications
WHEN NOT EXISTS(SELECT 1 FROM dataset_versions v JOIN dataset_jobs j ON j.version_id=v.id
 WHERE v.id=NEW.version_id AND v.dataset=NEW.dataset AND v.trade_date=NEW.trade_date AND v.status='published'
 AND v.record_count>0 AND v.record_count=(SELECT COUNT(*) FROM dataset_records r WHERE r.version_id=v.id)
 AND j.stage='publish' AND j.verify_cursor=v.record_count AND j.verify_chain=v.root_hash
 AND j.lease_token IS NOT NULL AND j.lease_until>unixepoch())
BEGIN SELECT RAISE(ABORT,'DATASET_PUBLICATION_GATE_FAILED'); END;
