# V2 daily data and shared UI release

This release preserves both Site identities, Source SELECT-only capability,
HMAC identity and PostgreSQL membership. No runtime feature flag, Secret value,
D1 schema, Writer or schedule is changed by the build.

## Verified public evidence (not a production publication)

On 2026-10-21 after close in Asia/Taipei, official TWSE MI_INDEX returned HTTP 200,
stat OK and date 20261021. Original SHA-256:
7324c8cb60b1e17607bd380292628774c25751b54a7ce98dae154cdf1a04aaab.
1383 raw securities: 1245 valid canonical OHLCV; 7 official OHLC-unavailable;
131 outside the existing canonical symbol scope. Preserve partial.

The same day's official T86 returned HTTP 200, stat OK, date 20261021, 1337 raw
rows, SHA 2fb5a876d54dd43b91268753d58eb6ab0b849a7e5594e336b57e803eb08c2f01.
1235 canonical rows passed share-unit, duplicate, group buy-minus-sell and
foreign + trust + dealer = total checks. This is not a published ranking update.

2330 close 2420, verified 10/20 close 2405; 2383 close 4990 / prior 4945;
1303 close 320.5 / prior 296. These are retained official-input validations,
not evidence that a Site or remote D1 has already advanced to 10/21.

Official requests were bounded, read-only and their raw responses are outside Git.
TPEx JSON/CSV /errors redirects remain unresolved. Documentation access to its
OpenAPI page also failed in the research tool; this does not establish a new
HTTP status for the deployed CSV path or justify bypassing access restrictions.

## Daily update candidate

Independent market-data-service adds authenticated `/v1/latest?market=TWSE`
and signed `/v1/stock-history` readers over immutable published generations.
The new `/update/day` role requires a distinct UPDATER_KEY; it cannot use Reader
or Admin identity interchangeably. Source Sites never receive ADMIN_KEY or
UPDATER_KEY. Schema/migrations and test database identity are unchanged.

A tick performs at most one 25-row checkpoint; a complete 1383-row day needs
roughly 108 ticks including verification. Three isolated after-close cron calls
are insufficient. The proposed test schedule is `* 8-15 * * 1-5` (16:00-24:00
Asia/Taipei), **not enabled**. A daily fetch has at most 16 attempts with 15-minute
cooldown; pending-source ticks do not mutate the job or refetch. Non-trading or
unpublished dates never become empty successful publications. Weekend detection
is not an exchange holiday calendar: actual official status/date and existing
publications decide availability. Missing calendar sessions fail history closed.

Source's `MARKET_REMOTE_LATEST_ENABLED` defaults off. When separately approved,
it discovers the actual published head at the fixed authenticated Worker origin,
then verifies every latest-page row/hash and final root using the existing
bounded concurrent Reader. Prior references require adjacent verified dates and
matching official signed changes. Historical bars require a nonce-bound signed
response, row hashes, dates, identity, units and no missing intervening session;
maximum 40 records / 60 calendar days. MA/KD/MACD reuse analyze(); adjusted and
minute bars remain untouched. Existing pinned publication stays the rollback.

This does not authorize new Source D1 history persistence. Continued operation
beyond the bounded read-through window needs a separately approved history
persistence/retention plan; it is not silently treated as an unlimited archive.

## 60-minute cause and candidate

The deployed Source product router resolves intraday through published snapshots,
not the legacy mutating /api/intraday handler. A missing snapshot now has the
stable code MARKET_READER_INTRADAY_NOT_PUBLISHED. It is not evidence of a new
Yahoo 429 or invalid Fugle key.

`MARKET_INTRADAY_LIVE_ENABLED` defaults off; runtime exposes FUGLE_API_KEY only
when that separate gate is on and the existing lots-start-regular-v1 contract
matches. The candidate uses the existing requestFugle60m and normalizer, one
GET, 28-day range, minimum 60 completed candles, 13:30 tail cutoff, lot-to-share
conversion, bounded memory cache, request coalescing, cooldown and no D1 writes.
UI 30-second minute polling was removed. No Yahoo fallback or retry is added.

Official Fugle documents list historical candles and timeframe 60 at
https://developer.fugle.tw/docs/data/http-api/historical/candles/ and historical
request limits at https://developer.fugle.tw/docs/pricing/ (60/min in the listed
personal tiers). This does not prove the runtime key's validity, account usage,
redistribution rights or remaining allowance. No subscription or paid resource
was added. A real request remains pending separate capability approval.
Per-isolate memory limits do not claim a globally shared cache or quota.

## Shared UI and taxonomy

- One market-date line; partial/missing/stale details remain expandable.
- Quote/prior/history/indicator dates remain in a stock data-status disclosure.
- MA values retain colors and grouping. Price axes keep prior no-comma rules.
- Dock portals to document.body; fixed positioning, safe area and body padding.
  It cannot escape an outer iframe; device verification must use the Site URL.
- Packaging/testing evidence for 3711, 2449 and 6239 is sourced from their company
  pages; 2449 testing does not imply ASIC design. Semiconductor material, IC
  design and ASIC representative evidence is also explicit, with dated citations.
- Classification is applied to the full available universe before market/industry
  filtering and TopN. Zero matches in incomplete data is distinguished from a
  genuinely empty complete universe. Unreviewed companies remain pending.

The audit covers 1984 catalog equities, but fine business classifications are not
all independently reviewed. Do not describe the entire industry map as complete.
Only synthetic/local and retained-official-input checks have run. The ten mobile
screenshots were not attached to this turn, and no managed browser bridge was
available; actual iPhone layouts and formal end-to-end flows remain unverified.

## One approval request, not yet executed

1. Independent TEST Worker only, account f3daff96c8ef17ca3dc70c3ef051546e,
   stock-lens-market-data-test / bdcfcca3-b13e-4fd4-95aa-62d370a53565:
   deploy the candidate without migrations or Cron. Keep old version
   97ca4b79-5bc1-4232-b971-69579f96f2c3 and immutable 10/20 publication/root.
2. Capture the current test database (now containing 10/20, not the formerly empty
   DB) into a private encrypted export and verify its isolated restore/checksum.
   Reuse existing backup tooling; do not repeat login, identity queries or 0001/0002.
   A Time Travel bookmark alone is not the restore evidence.
3. If that gate passes, authorize one 10/21 job, bounded 25-row continuation,
   exact record count/root/Reader readback, a repeated zero-step update and old
   10/20 root preservation. Stop on lease loss, 1102, date/hash/unit mismatch,
   401/403/429 or any cross-resource dependency. No Sites formal D1 writes.
4. Only after real readback, enable Source MARKET_REMOTE_LATEST_ENABLED and
   verify Source 2330/2383/1303, then Locked through its HMAC Reader. On failure
   set only this flag to 0 and republish; the original pinned 10/20 Reader remains.
5. Conditionally approve the TEST daily schedule only after those checks and CPU /
   D1 measurements pass. Never claim this enables the paused Sites automation.
   Force-update integration needs the separate least-privilege updater capability
   and authenticated operator Origin/role checks; this release does not give that
   key to public browsers or pretend refresh currently launches a Writer.
6. Separately opt into one existing Source Fugle-key request using the new memory-
   only gate if account rights/allowance permit. On 401/403/429/validation/network
   failure disable that gate, republish and do not retry. No Secret value changes.

Logical rollback selects the preserved 10/20 generation; it is not a claim of
whole-database restoration. Do not clear or reverse over newer publications.
Cold end-to-end reads must also fit the existing Locked 6-second transport
before activation; local mock latency is not remote performance evidence.
Source formal D1 backup/restore is still unverified; its Writer/Cron stay blocked.
T86 persistence, TPEx publication and their daily schedules are not completed by
this TWSE price-job candidate. Do not redate rankings, streaks, anomaly or ETF
flows before those datasets have their own published history and validated joins.


## Owner feedback follow-up: theme coverage and stale ranking (2026-10-21)

Owner accepted packaging/testing on Source v33, but did not accept CPO, silicon photonics, water-cooling connectors, or ranking freshness. This is not approval for Writer, Cron, Source credential expansion, or Locked deployment.

- CPO had no reviewed company entry; the optical fine selectors did not match silicon-photonics theme-only entries. Added explicit secondary-business and theme claims for 6442 (EZconn 2025 annual report, published 2026-03-28) and 3363 (FOCI ReLFACon product disclosure, 2023-01-18). This is documented development/application exposure, not a production-volume or revenue claim.
- 6805 already matches the existing QD fine/theme selectors in the retained official TWSE input. Its reported browser zero is not proven to have a single root cause. Canonical connector aliases and current cited local evidence now survive incomplete stored classifications. Added Fositek's own 2024 sustainability report, p.4, for the connector application. No speculative name matching.
- Retained 2026-10-20 official input replay through the actual remoteHeatmapView/prepareHeatmapUniverse graph: 1383 source rows, 1243 validated rows, 1240 catalog-mapped rows, 1088 heatmap-eligible rows. CPO/silicon photonics: 6442 on TWSE; QD: 6805; packaging/testing: 3711/2449/6239. This is offline replay, not fresh remote publication or browser acceptance. 3363 is TPEx: no TWSE quote is invented for it.
- Empty selections distinguish unreviewed business coverage, other-market companies, and missing trusted quotes. Other unaudited categories remain explicitly incomplete; this change does not claim the taxonomy is exhaustive.
- The common page refresh previously requested refresh=1, a path intentionally denied by the Source Writer boundary. Snapshot refresh now uses only existing read endpoints and displays the independent institutionalDate, not a quote date. Official ranking updates are still not enabled. No T86 publication, persistence, Writer/Cron change or new role/credential is performed.

Both branches: 9 focused UI/classification tests pass; builds pass; TypeScript existing baseline remains Source 142 / Locked 139, zero new errors (coordinates and missing D1 ambient-type suggestion normalized). Source built-artifact guard passes; Writer blocked and scheduled inert. React review: derived availability is memoized; no new effects, polling, credentials, browser writes or UI-specific theme state. Actual mobile rendering still needs owner-browser acceptance; no screenshot was fabricated. Locked stays on live v8 pending Source acceptance.
