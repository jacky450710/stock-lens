CREATE TABLE IF NOT EXISTS production_etf_universe (
 etf_code TEXT PRIMARY KEY NOT NULL,
 etf_name TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('active','passive')),
 current_date TEXT NOT NULL,
 previous_date TEXT NOT NULL,
 current_count INTEGER NOT NULL,
 previous_count INTEGER NOT NULL,
 pair_status TEXT NOT NULL CHECK(pair_status='complete'),
 source TEXT NOT NULL,
 validated_at TEXT NOT NULL,
 CHECK("current_date">"previous_date"),
 CHECK(current_count>0 AND previous_count>0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS etf_pool_exclusions (
 etf_code TEXT PRIMARY KEY NOT NULL,
 reason TEXT NOT NULL,
 current_count INTEGER,
 previous_count INTEGER,
 current_date TEXT,
 previous_date TEXT,
 checked_at TEXT NOT NULL
);

--> statement-breakpoint
-- Candidate diagnostics only. Existing report payloads and member tables are untouched.
INSERT INTO etf_pool_exclusions (etf_code,reason,current_count,previous_count,current_date,previous_date,checked_at)
SELECT m.etf_code,
 CASE WHEN c.etf_code IS NULL THEN 'CURRENT_FULL_HOLDINGS_MISSING' WHEN p.etf_code IS NULL THEN 'PREVIOUS_FULL_HOLDINGS_MISSING' ELSE 'PAIR_AWAITING_VALIDATION' END,
 CASE WHEN json_valid(c.payload) THEN json_array_length(c.payload,'$.rows') ELSE NULL END,
 CASE WHEN json_valid(p.payload) THEN json_array_length(p.payload,'$.rows') ELSE NULL END,
 c.data_date,p.data_date,strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM etf_master m
LEFT JOIN etf_holdings_reports c ON c.etf_code=m.etf_code AND c.data_date=(SELECT MAX(data_date) FROM etf_holdings_reports WHERE etf_code=m.etf_code)
LEFT JOIN etf_holdings_reports p ON p.etf_code=m.etf_code AND p.data_date=(SELECT MAX(data_date) FROM etf_holdings_reports WHERE etf_code=m.etf_code AND data_date<c.data_date)
WHERE NOT EXISTS (SELECT 1 FROM production_etf_universe u WHERE u.etf_code=m.etf_code)
ON CONFLICT(etf_code) DO NOTHING;
