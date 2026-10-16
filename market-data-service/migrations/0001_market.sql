PRAGMA foreign_keys = ON;
CREATE TABLE quote_versions (
  id TEXT PRIMARY KEY,
  trade_date TEXT NOT NULL,
  provenance TEXT NOT NULL CHECK(provenance IN ('official','fixture')),
  status TEXT NOT NULL CHECK(status IN ('staging','sealed','published')),
  source TEXT NOT NULL,
  metadata TEXT NOT NULL CHECK(json_valid(metadata)),
  record_count INTEGER NOT NULL DEFAULT 0 CHECK(record_count >= 0),
  root_hash TEXT,
  created_at TEXT NOT NULL,
  published_at TEXT
);
CREATE TABLE quotes (
  version_id TEXT NOT NULL REFERENCES quote_versions(id),
  symbol TEXT NOT NULL,
  ordinal INTEGER NOT NULL CHECK(ordinal >= 0),
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  sha256 TEXT NOT NULL CHECK(length(sha256)=64),
  PRIMARY KEY(version_id,symbol),
  UNIQUE(version_id,ordinal)
);
CREATE TABLE publications (
  trade_date TEXT NOT NULL,
  provenance TEXT NOT NULL,
  version_id TEXT NOT NULL UNIQUE REFERENCES quote_versions(id),
  PRIMARY KEY(trade_date,provenance)
);
CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  request_hash TEXT NOT NULL,
  version_id TEXT NOT NULL REFERENCES quote_versions(id),
  trade_date TEXT NOT NULL,
  provenance TEXT NOT NULL,
  stage TEXT NOT NULL CHECK(stage IN ('fetch','write','verify','publish','complete','failed','resource_exceeded')),
  raw_json TEXT CHECK(raw_json IS NULL OR json_valid(raw_json)),
  total_items INTEGER NOT NULL DEFAULT 0,
  cursor INTEGER NOT NULL DEFAULT 0,
  processed_items INTEGER NOT NULL DEFAULT 0,
  excluded_items INTEGER NOT NULL DEFAULT 0,
  filtered_items INTEGER NOT NULL DEFAULT 0,
  chain TEXT NOT NULL,
  verify_cursor INTEGER NOT NULL DEFAULT 0,
  verify_chain TEXT NOT NULL,
  lease_token TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  last_metrics TEXT,
  fetch_attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX one_active_job ON jobs(trade_date,provenance)
  WHERE stage IN ('fetch','write','verify','publish');
CREATE TABLE access_windows (
  role TEXT NOT NULL, window INTEGER NOT NULL, hits INTEGER NOT NULL,
  PRIMARY KEY(role,window)
);
CREATE TABLE request_nonces (
  role TEXT NOT NULL, nonce TEXT NOT NULL, expires_at INTEGER NOT NULL,
  PRIMARY KEY(role,nonce)
);
CREATE INDEX nonce_expiry ON request_nonces(expires_at);
CREATE TRIGGER quotes_no_update BEFORE UPDATE ON quotes BEGIN
  SELECT RAISE(ABORT,'QUOTE_IMMUTABLE');
END;
CREATE TRIGGER quotes_insert_staging BEFORE INSERT ON quotes
WHEN (SELECT status FROM quote_versions WHERE id=NEW.version_id) <> 'staging' BEGIN
  SELECT RAISE(ABORT,'VERSION_SEALED');
END;
CREATE TRIGGER quotes_delete_staging BEFORE DELETE ON quotes
WHEN (SELECT status FROM quote_versions WHERE id=OLD.version_id) <> 'staging' BEGIN
  SELECT RAISE(ABORT,'VERSION_SEALED');
END;
CREATE TRIGGER version_no_delete BEFORE DELETE ON quote_versions
WHEN OLD.status <> 'staging' BEGIN SELECT RAISE(ABORT,'VERSION_IMMUTABLE'); END;
CREATE TRIGGER version_no_replace BEFORE INSERT ON quote_versions
WHEN EXISTS(SELECT 1 FROM quote_versions WHERE id=NEW.id AND status<>'staging')
BEGIN SELECT RAISE(ABORT,'VERSION_IMMUTABLE'); END;
CREATE TRIGGER version_transition BEFORE UPDATE ON quote_versions
WHEN OLD.status <> 'staging' AND NOT (
  OLD.status='sealed' AND NEW.status='published' AND
  NEW.id=OLD.id AND NEW.trade_date=OLD.trade_date AND NEW.provenance=OLD.provenance AND
  NEW.source=OLD.source AND NEW.metadata=OLD.metadata AND NEW.record_count=OLD.record_count AND
  NEW.root_hash IS OLD.root_hash AND NEW.created_at=OLD.created_at AND NEW.published_at IS NOT NULL
) BEGIN SELECT RAISE(ABORT,'VERSION_IMMUTABLE'); END;
CREATE TRIGGER publication_no_update BEFORE UPDATE ON publications BEGIN
  SELECT RAISE(ABORT,'PUBLICATION_IMMUTABLE');
END;
CREATE TRIGGER publication_no_delete BEFORE DELETE ON publications BEGIN
  SELECT RAISE(ABORT,'PUBLICATION_IMMUTABLE');
END;
CREATE TRIGGER publication_no_replace BEFORE INSERT ON publications
WHEN EXISTS(SELECT 1 FROM publications WHERE trade_date=NEW.trade_date AND provenance=NEW.provenance)
BEGIN SELECT RAISE(ABORT,'PUBLICATION_IMMUTABLE'); END;
CREATE TRIGGER publication_valid BEFORE INSERT ON publications
WHEN NOT EXISTS (
  SELECT 1 FROM quote_versions v JOIN jobs j ON j.version_id=v.id
  WHERE v.id=NEW.version_id AND v.status='published' AND v.trade_date=NEW.trade_date
  AND v.provenance=NEW.provenance AND v.record_count>0
  AND v.record_count=(SELECT COUNT(*) FROM quotes q WHERE q.version_id=v.id)
  AND j.stage='publish' AND j.verify_cursor=v.record_count AND j.verify_chain=v.root_hash
) BEGIN SELECT RAISE(ABORT,'PUBLICATION_GATE_FAILED'); END;
