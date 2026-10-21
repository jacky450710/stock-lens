# Pinned TWSE dates, previous close and raw-history read-through

Scope: Source only, TWSE 2026-10-20 publication, 1243 records, `partial`, unchanged
root `ce5d4f04484e21a733b021e065f506efd2e701f527a7d174407a7e84f4f15f88`.
This does not enable Writer, Cron or a formal D1 repair.

## Proven cause and evidence

The official 10/20 response has signed changes. Phase 1 normalization deliberately
cleared undated references, making the verified publication's changes null.
The original 10/19 response was already retained at
`market-data-service/.local/official.json`; a single official 10/19 GET reproduced
its SHA-256 `ed065bae5d32a30f47b53ef10fd455307280c3114c111bff04f41a9976bcc8c2`.
No second 10/20 provider fetch was needed. That retained payload's SHA-256 is
`959b02b6d28ffc52b9880db20d2df822df7d74ec60820ecf8f54813862e8107f`.

The reference contract contains hashes only, not recoverable quote/backup rows.
Its 1241 valid 10/19 OHLCV rows authenticate 1235 current references. In the actual
retained-data replay the existing UI universe remains 1088 securities: 1082 have
verified changes and six remain unknown. Total turnover, TopN and industry
selection are unchanged. Flat verified changes are zero; unknown stays null.
2330: close 2405, prior 2420 on 10/19, change -15 (-0.6198347107%).
2317: 241.5 versus 239.5 (+0.8350730689%).
2454: 4150 versus 4205 (-1.3079667063%).
These are official-input replay results, not a production UI acceptance claim.

## Read-only operation

`MARKET_TWSE_DATED_READS_ENABLED` defaults off. When enabled, prefer a stored
`official-price-day:TWSE:2026-10-19` whose complete normalized contents match the
contract. Otherwise issue one bounded GET to the fixed TWSE 10/19 URL, no secret
or cookie, manual redirect rejection, 2.5-second timeout, 1MB body limit, exact
payload SHA/date/status/row checks. No retry; failures cool down five minutes.
Verified references are cached for 15 minutes in isolate memory, with in-flight
coalescing. No persistence or reliable background execution is assumed.

A current reference must match symbol, market, dates, full OHLCV and official
signed change against the actual 10/19 close. Ex-right/dividend X markers,
reference conflicts and missing prior securities are never inferred from 10/16.
Enriched response fields carry separate reference evidence. The remote root
continues to identify the untouched original publication, not the derived fields.

A raw history may bridge the pinned 10/16 -> 10/19 -> 10/20 gap only after the
existing 10/16 close matches the official 10/19 prior-session commitment and both
new daily records validate. The weekend gap is fixed; no arbitrary gap filling.
Conflicts retain the old history. Reuse `analyze`, aggregation and CDP formulas;
never derive intraday or adjusted records. Keep adjusted history at its actual
covered date with explicit partial metadata and exact raw-date subset checks.
The UI separately labels quote, previous close, raw-history and raw-indicator
calculation dates, plus the persisted/adjusted history dates.

This is **response-only history assembly**, not a formal D1 backfill. An inability
to obtain references rejects current full analysis before a credit can be consumed.
If a stock's history cannot be verified, it stays historical-only and the signed
response has no chargeable primary analysis. One verified history date authorizes
all that stock's resources; auxiliary data does not require a second credit after
a member spends the final credit on the primary analysis. Membership SQL, trial
allocation, UUID Admin and HMAC identity checks are unchanged.

## Deployment and stop conditions

Build/test with the new flag absent. Deploy Source first, enable only this ordinary
flag, republish settings, then verify 2330 price/prior/both real days and heatmap.
Only after real Source acceptance may the prepared Locked version be deployed.
On reference timeout/hash/date/identity failure disable only this new flag and
republish the same version; retain the already working pinned 10/20 Reader.
Never clear Source snapshots, adjust quotas or substitute a different date.
TPEx retains its actual existing date/unavailability and is not advanced to 10/20.

## One conditional approval plan for permanent Source persistence

No backup/restore guarantee for Sites Source D1 has been established. The Source
schema overview confirms binding DB and tables data_snapshots,
data_snapshot_chunks, trusted_market_snapshot_records, adjusted_price_history.
The independent Cloudflare database and its Time Travel are not this database.
The new reference commitments are not a backup and do not pass Writer's gate.

Before a formal write, obtain separate approval for this bounded plan:
1. Keep all Writer/Cron entrances blocked. First scope to stock:2330 only.
2. Export that exact old data_snapshots row and every referenced immutable chunk
   without truncation to owner-controlled private encrypted storage; include Site,
   binding, key, generation, schema, row/chunk counts, lengths and SHA-256 manifest.
   A protected untruncated export path must actually be verified first; native
   paginated table previews and code-version rollback are insufficient.
3. Restore the captured generation into isolated SQLite and verify exact payload,
   10/16 history, schema/indexes, checksum, and lossless recovery. No formal restore.
4. Only after this evidence passes, authorize a separately reviewed scoped operator
   to append the verified 19/20 raw OHLCV to stock:2330 through the existing snapshot
   generation model. Use CAS on the old pointer/date/hash; preserve old chunks and
   disable cleanup. Do not touch adjusted_price_history, members or other dates.
5. Read back the new generation, count, per-date OHLCV, units, analysis and hash.
   On failure stop; a conditional pointer reversal to the captured unchanged old
   generation is the scoped rollback, not a database-wide restore. Never reverse
   over a newer concurrent publication. No extra symbols without a new manifest.

Until steps 2-3 have real evidence, permanent Source writes remain blocked. The
read-through can deliver genuine dated data without lowering that safety gate.

## Offline reproducibility

`node scripts/build-dated-reference-contract.mjs --previous /private/public-twse-20261019.json --current /private/public-twse-20261020.json --output lib/data/twse-dated-reference-contract.json`

Supply only the retained public official responses, never credential files. Keep
raw responses/backups outside Git. Runtime consumes the compiled fixed contract;
no HTTP caller can select dates, URLs, contracts or a wider scope.

## Local checks rerun for this change

- Dated reference/history/source HMAC integration cases pass (synthetic isolated
  inputs, no production membership or D1 writes).
- Retained official 19/20 replay separately proves 1082 colored / 6 unknown
  eligible heatmap entries, unchanged turnover and TopN/industry membership.
- Locked market BFF regression passes, including zero credit consumption for
  Source failure, invalid quote and same-date quote/OHLCV conflict.
- Both builds pass. TypeScript baseline remains Source 142 / Locked 139 errors,
  with zero new semantic errors; these baselines are not a clean typecheck pass.
- Built Source artifact audit confirms SELECT-only DB capability, Writer blocked,
  scheduled no-op and no new bindings or migration payloads.
- These checks are local; production reference fetching, actual historical base
  compatibility and browser charts require separate runtime acceptance.
