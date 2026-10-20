# Premium market repair — controlled changes pending owner authorization

## Verified runtime facts (2026-10-20, read-only)

- Source/Unlocked appgprj_6ac7d3e5dd448191a733e606cae4b7b2: v23 / 8f2276a4461745c0848946de0313b253ef77deac.
- Locked V2 appgprj_6ad569d4c89c8191a573bd4568f3bcda: v5, owner-private, Supabase membership; market reads disabled and no Reader credentials.
- Source D1 published daily keys: TWSE through 2026-10-16; TPEx through 2026-10-08. The dynamic heatmap Reader reads these daily keys independently of the older 10/14 aggregate pointer. trusted_market_snapshot_records is empty; no separate complete TPEx replica exists there.
- TWSE official MI_INDEX requested once for 20261019: HTTP 200, stat OK, date 20261019, daily table 1381 rows before normalization. This is source publication evidence, NOT a D1 write or proof all rows pass validation.
- TPEx external diagnostics from Codex returned proxy CONNECT 403; actual official redirect Location/current full payload remain unverified. Do not classify it as a TPEx HTTP 403.
- Persisted TPEx price job: blocked_validation/OFFICIAL_PRICE_HTTP_302 at cursor 2026-10-12. TPEx institutional: blocked_validation/TPEx_HISTORY_HTTP_302 at cursor 2026-10-14. Derived summary: blocked_validation/WRITER_ROW_COUNT_INVALID, no saved expected/received count; its exact rejected payload cannot be reconstructed from the available job metadata.
- TWSE job effective date 10/16, cursor 10/19; checkpoint last success 2026-10-20 09:53:49 Asia/Taipei is STEP progress, not proof 10/19 was published.
- Original automation Stock Lens Premium 每日盤後更新與雙站同步 is disabled. Browser-triggered single steps do not replace a durable daily scheduler.

## Prepared code, not deployed

Source: /api/locked-v2-market-reader is disabled unless MARKET_READER_V2_ENABLED=1. It accepts only the exact V2 Site ID using a fresh dedicated HMAC secret, timestamp, nonce and signed resource path; signs its response. It reads existing public snapshots/tables only, invokes no Writer or provider, and never reads membership tables. Same existing detailSnapshot and integrity gates are reused. No new tables, migrations or scheduling.

Source TPEx institutional adapter now uses the existing one-same-origin-redirect helper. Unknown hosts/login/challenge/error-page redirects and HTML are rejected. Known /errors destinations, including encoded paths, are rejected before a second request. This removes a confirmed adapter omission; live TPEx recovery is still unverified. The existing price helper and Writer validation gates are unchanged.

Locked routes require membership first and route market requests through the dedicated Reader rather than obsolete local D1/provider handlers. Source failures return bounded, classified errors, with no retries; in-flight dedup, 10-second successful public-data memory cache and 30-second per-resource failure cooldown. No persistent cache, keys or membership data are stored by this Reader. Complete successful primary stock analysis alone calls existing finish_analysis. The signed entitlementDate is the published daily stock date; intraday/quote/news dates do not create a second quota day or break reuse after credits are exhausted. Source failures, invalid payloads and anonymous requests never consume analysis credits. Existing Admin/member endpoints remain on Supabase.

Core resources: catalog, heatmap, summary/history market flow, star-map, update status, published daily stock/detail/history, cached 60m and cached quote. News, peer valuation, ETF, institutional and diagnostics requests also use existing read-only Source helpers; no legacy provider/local-D1 handlers run on V2. Unsupported resources fail closed. All runtime authorization and real-data acceptance are still pending. Existing analysis/MA/CDP/UI algorithms are unchanged.

## Authorization/configuration still required

1. Owner separately approves Source code/config publication and exact V2 read grant. No Source changes have been applied in this task.
2. Fresh dedicated HMAC value in Source MARKET_READER_V2_SECRET and V2 LOCKED_V2_READER_SECRET; never copy old PREMIUM_DATA_SYNC_KEY/Fugle/dispatch secrets. The same new value must be safely provisioned in the two server-only settings.
3. V2 LOCKED_V2_MARKET_READER_URL must equal the exact Source origin plus /api/locked-v2-market-reader. Source MARKET_READER_V2_ENABLED=1 and V2 LOCKED_V2_MARKET_READS_ENABLED=1 ONLY after authentication and transport are ready.
4. Source retains its current private/custom access policy. A supported private Sites transport credential is required as V2 LOCKED_V2_READER_DISPATCH_TOKEN. Current generate_siwc_bypass_token tool rotates a SITE-WIDE gate token; it does not offer a new per-client/per-path token. Do NOT rotate it or copy an existing production token as an implicit side effect. Owner/platform must approve an acceptable transport arrangement first. HMAC grants exact application-level read scope; a Site-wide gate token itself is not read-only.
5. Source data catch-up is a separate write authorization: identify restorable backup/rollback evidence, pass the existing five-row smoke/readback, then resume only bounded jobs from their saved checkpoints. Never bypass the backup gate, recover blocked_validation blindly, or start a full history replay. Schedule remains disabled.

## Deployment and rollback

Preserve Source v23 and V2 v5/revision3. Save the exact branch commit and no-migration artifact. Deploy Source disabled first only after owner approval; verify zero-data auth denial before opt-in. Configure fresh credentials safely and validate one authenticated read with a synthetic/owner test member; no member credit on failed Source data. Reuse successful Source cached 2330 60m, without fetching Fugle/Yahoo. Keep V2 owner-private.

Stop on 401/403, mismatched source/client/symbol/date/signature, timeout, 429, database access from V2 or unexpected quota effects. Disable new Reader switches and restore prior code versions if needed. Code rollback is NOT database recovery. No D1 data clearing, schema migration, old-site changes or scheduler resumption.

## Local evidence

Source tests: auth/default disabled, wrong client/signature/timestamp, signed response; synthetic full stock/history using SELECT-only fake D1 with forbidden membership-table assertions and zero fetch; TPEx same-origin redirect only/HTML rejection.
Locked tests: config fail-closed, exact Source/client, no cookie forwarding, dedup/cache/cooldown, 401/403/429/503/network/timeout/untrusted response; PGlite-backed actual member guards and charging prove no local D1 handler, no charge for Source failure/invalid analysis, one charge for repeated successful same-stock/day, anonymous denial before Source fetch. All data in these tests are synthetic, not official data repair evidence.

Both production builds passed locally. Typecheck retains the baseline errors; fresh exact Locked baseline comparison has zero added diagnostics (96 unique diagnostics each after file/line normalization). No claim of remote repair or production data verification follows from local tests.

## PR #13 conditional deployment boundary

The Source production candidate has only the exact HMAC Reader path. All other
paths (including historical diagnostics and static assets) pass the Worker and
are rejected; scheduled remains inert. The build redirects project Workers env
imports to a read-only capability: exact reviewed public-market SELECTs only,
no mutation/batch/session escape, no member tables and no unrelated runtime keys.
The packaged Worker is audited, hashed and tied to the saved production version.
No migrations, new storage or jobs are packaged.

Nonce replay rejection is bounded to 4096 entries per isolate, with the signed
30-second validity window; unexpired entries are not evicted to make room. It
cannot guarantee globally single-use nonces across isolates/restarts without a
shared atomic store. No persistent store was added or written for replay defense.

Sites exposes one Site-wide platform service-access credential, not independent
per-Reader transport credentials. Do not rotate it merely to add this Reader or
use an old Locked V1/Writer/sync credential. Under the owner's conditional grant,
only after the actual deployed Source version has the above reachable-route and
capability boundary may its supported platform gate credential be stored as a
Locked V2 server Secret, alongside a new exact-client HMAC Secret. The platform
credential's scope itself is Site-wide. A future Source Writer/admin restoration
must have independent authorization; restoring routes protected only by that
platform credential would invalidate the approved Reader isolation.

Locked membership stays on its existing PostgreSQL gateway. Test source reads
with authenticated GETs (status and stock-summary), not successful analysis POSTs
that legitimately consume a credit. Production tests must be reported separately
from synthetic tests; network policy denials are not Source HTTP failures.
