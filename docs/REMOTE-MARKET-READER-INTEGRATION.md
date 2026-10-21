# Independent market Reader integration — bounded first publication

## Verified progress and boundaries

Owner-reported remote deployment:
- Origin: https://stock-lens-market-data-test.jacky450710.workers.dev
- Worker version: 97ca4b79-5bc1-4232-b971-69579f96f2c3
- Official TWSE 2026-10-20, 1243 records, partial.
- Root: ce5d4f04484e21a733b021e065f506efd2e701f527a7d174407a7e84f4f15f88
- Anonymous Reader and Reader-to-Admin: 401. Idempotent repeat: zero steps.
- TPEx CSV: 302 / TPEX_PUBLISHED_HTTP_302; not published. Cron disabled.

The new main adapter reproduced that exact root from the retained official
1383-row payload and accepted 1243 records through 13 locally replayed Reader
pages. This is new adapter compatibility evidence, not another live remote read.
No secret or raw market backup is committed. Production Source integration remains
disabled until the owner separately approves the formal read cutover and configures
a Reader-only backend Secret. No Windows login/backup/migration/deployment repeat.

## One shared data path

Unlocked browser -> Source publishedMarketResource -> remote-market-reader GETs.
Locked member -> existing authenticated BFF -> existing exact-site private/HMAC
Source Reader -> same publishedMarketResource -> same remote-market-reader.

Only Source receives the Reader key. Locked does not receive remote credentials.
No membership information, cookies, Sites dispatch token, Supabase material or
Admin/Writer credential goes to the market Worker. Origin/path are fixed in code.
The existing Source private policy, HMAC boundary, D1 SELECT allowlist and blocked
Writer/scheduled entrypoints remain intact. Locked stays owner-private and uses
its existing Supabase account/session/quota service.

## Reader correctness and resources

The deployed Reader v1 HMAC signing message and canonical row/hash chain are used.
Validate exact official provenance, date, pinned root/count, immutable generation,
publication timestamp, metadata, shares/TWD units, OHLCV, symbol uniqueness, ordinal,
page cursor, each row SHA-256 and final root. Never infer a dated previous close
from an undated change. Reject HTML, redirects, 401/403/429, corrupt JSON and
same-length mutation. Four-second total timeout (inside the existing six-second Locked Reader budget); no automatic retry. Stock detail and remote reads overlap. Log only accepted date/count/root or safe rejection code/status, never rows/keys. Stop on the
first failure. 429 cooldown five minutes; other failures one minute.

Max 2000 rows, 20 pages, 100 rows/page, 220KB/page and 2MB total. First verified
1243-row load is 13 GETs; concurrent requests share an isolate-local promise.
A successful explicitly pinned immutable version is retained in isolate memory;
no D1/R2/KV persistent cache. Cache scope includes date/root/count and a hash of the
key, so configuration/key changes invalidate authorization reuse. Across isolates,
there is no global exactly-once guarantee; the service's 120 Reader requests/minute
limit still applies. The two owner-private Sites must not be called unboundedly.

Important: remote service authentication writes bounded nonce/rate counters in
**independent test D1**. A Reader cannot publish quotes or run jobs. It is incorrect
to claim the remote authenticated GET causes zero writes of any kind. The main
adapter itself writes neither Source D1 nor membership data.

## Partial data and indicators

Heatmap view uses actual TWSE date/turnover/OHLCV; missing previous close stays
null and has an explicit unknown color/label, distinct from 0%. Keep TPEx's own
old date and partial status. Missing/unsupported symbols are not invented. The
original complete Sites snapshot is retained unchanged in D1; the new overlay
exists only in the response. Same/newer existing market snapshots take priority.
Institutional flow/star-map, ETF holdings, intraday, adjusted history and derived
snapshots retain their existing sources and individual dates.

New daily quote and technical history are separate fields/dates. No day is
appended and no MA/KD/MACD/CDP/60m algorithm changes. A canonical daily quote cannot
become a provisional intraday bar. Existing history must have 60 valid bars for
complete analysis; a single publication cannot manufacture them. Incomplete
intervening history remains explicitly marked. Missing remote symbol fails as
REMOTE_SYMBOL_NOT_PUBLISHED rather than producing a current quote. Remote source
or validation failure returns an error before Locked quota completion. Successful
historical analysis keeps its true historical entitlement/charge date, not the
new quote date. Locked independently validates quote identity/dates/metadata and
preserves atomic PostgreSQL quota and same-symbol/day deduplication.

## Concentrated owner approval / safe Secret configuration

Scope only Source appgprj_6ac7d3e5dd448191a733e606cae4b7b2:
1. Owner stores the independent test Worker's Reader-only key as server Secret
   MARKET_REMOTE_READER_KEY using the Sites secure Secret input. Never paste it
   into chat, GitHub, URL or a public variable. Do not use ADMIN_KEY or old tokens.
2. Non-secret configuration, after explicit Source-read-cutover approval:
   MARKET_REMOTE_TWSE_DATE=2026-10-20
   MARKET_REMOTE_TWSE_COUNT=1243
   MARKET_REMOTE_TWSE_ROOT=ce5d4f04484e21a733b021e065f506efd2e701f527a7d174407a7e84f4f15f88
   MARKET_REMOTE_READS_ENABLED=1
3. Publish configuration through the supported private Sites deployment workflow.
4. One bounded cold Reader load; verify root/count/date, partial/unknown-change
   heatmap, member 2330 analysis, historical indicator date, no anonymous analysis,
   no Source mutations and no failed-source charge. Deduplication reuses this same
   publication across both Sites. Real validation must come from runtime/owner
   evidence; local replay is not formal acceptance.

No formal Source Writer, schema, Cron, existing Secret value, Reader audience or
member account change is included. No Reader key or Admin key is copied to Locked.

Stop on 401/403/429, network/timeout, mismatch, invalid units, unexpected Source
write, quota anomaly, CPU/resource exhaustion or incomplete UI behavior.
Rollback: set MARKET_REMOTE_READS_ENABLED=0 and publish only Source configuration;
verify retained dates/data. If necessary restore Source v27 and Locked v7 saved
versions. Disable the overlay before rolling back the new unknown-change UI.
No cache clearing or D1 restore is part of this read-only rollback.

## Actual update work still outstanding

First pin is deliberately one immutable date, not automatic date discovery.
Before normal daily production updates: supply authenticated bounded publication
manifest discovery, persist/verify missing history and credible previous session
references, validate lawful TPEx source from the remote runtime (the known 302 is
not success), verify the independent service's bounded updater/scheduler remotely,
then approve exact Writer/update-trigger credentials and Cron separately. The
existing /admin/update-day candidate and disabled daily scheduler are retained;
this integration neither enables them nor puts an Admin key into either Reader.
The current Source force-refresh still rereads snapshots and must not be reported
as a live Writer. Independent test D1 backup/restore is not Sites Source recovery.
