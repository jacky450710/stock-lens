# Recovery handoff — real provider evidence and external access gate

2026-10-20, Asia/Taipei. Continues PR #7/#8/#9, without redeployment or production
market/member writes. Diagnostic opt-in stays 0; Source v24 remains write-frozen.

## New evidence (not a production publication)

At approximately 17:32 Taiwan time, one TWSE request for 2026-10-20 returned
HTTP 200 application/json, 1383 raw rows. Existing independent service validation
produced 1243 OHLCV-valid canonical records, 9 official-OHLC-unavailable exclusions and 131 records
rejected by its numeric-only canonical symbol rule. The excluded securities include
legitimate funds, REITs, ETNs and preferred-name/code patterns. Two of the nine
OHLC-unavailable rows (2321, 3018) have nonzero volume, so they must not be labelled
non-traded. The service reports partial because a dated previous
reference is required. No database was written.

The previous reference file was not present locally. One necessary official
2026-10-19 request then returned HTTP 200, 1381 raw rows. Using the existing
normalizer and completeOfficialPrices entirely offline, the ordinary-equity
subset for 10/20 had 1088 raw records, 1085 normalized, 1080 with a verified 10/19
reference and 5 without one. Three records were not retained by the existing normalizer; individual rejection
reasons were not separately inspected. No extra
historical network fetches were made; missing references remain missing. These
counts describe different explicitly stated scopes and MUST NOT be substituted
for a whole-market publication count or marked complete.

Response hashes:
- 10/20: 959b02b6d28ffc52b9880db20d2df822df7d74ec60820ecf8f54813862e8107f
- 10/19: ed065bae5d32a30f47b53ef10fd455307280c3114c111bff04f41a9976bcc8c2

Each government-linked TPEx CSV URL was tried once. Both were stopped by the
Codex proxy: CONNECT 403, curl 56, HTTP 000. This is NOT a TPEx HTTP 403 or evidence
that the download is unavailable from a supported runtime. No retry, alternate
proxy, credential forwarding, Source inspection or D1 mutation was performed.

## Reader defect fixed locally

publishedMarketResource('etf') called readEtf(), whose default behavior wrote the
production ETF eligibility pool/exclusions and two audit summaries. Stock detail
also called the same function via readDecisionEtf(), potentially hiding write
attempts inside its fallback catch. This violated the purported pure Reader
boundary even though previous empty-dataset fixtures passed.

Both paths now explicitly request readOnly:true. Existing ETF calculations,
output, provider policy, eligibility rules and default maintenance behavior are
unchanged. A populated-universe fixture checks both direct ETF and full stock
Reader paths: all statements are SELECT, no provider calls or batch writes.
This does not enable any production Reader, grant a Site dispatch token or solve
the independent private transport requirement.

## Storage decision

| Route | Reuse / cost | Recovery evidence | Remaining implementation / risk |
|---|---|---|---|
| Existing Sites D1 | Minimum code; no new resource | No supported export/PITR/restore channel is exposed by available Sites tools; logical DB binding is not a database UUID | Application export authentication/version stability and an actual original-D1 restore channel remain unproven; completion time depends on platform capability |
| Owner-controlled Workers + existing independent test D1 | Reuse market-data-service Phase 2F commit 4d936cc54e5c01ff06daff08b231e5c0b7ff2152; no member migration | Cloudflare supports SQL export/import and Time Travel (7 days on Free), but this account/database has NOT been API verified or remotely exercised | First remote ownership/empty-DB check, test migrations, synthetic bookmark/export/restore test; MVP currently TWSE-only, TPEx/provider validation and application Reader adapters still need integration |

Recommendation: proceed with the existing owner-controlled test D1 as a parallel
recovery path, not another UI or Writer rewrite. Keep Sites D1 and every old
snapshot untouched. Do not assume a Free account guarantees every workload fits:
D1 currently includes 5 million reads/day, 100,000 writes/day, 5GB total account
storage; measure actual D1 meta and Worker CPU before any daily schedule. Never
automatically upgrade a paid plan or resume an unbounded replay.

Official references:
- https://developers.cloudflare.com/d1/reference/time-travel/
- https://developers.cloudflare.com/d1/best-practices/import-export-data/
- https://developers.cloudflare.com/d1/platform/pricing/

Time Travel restore overwrites its target in place and is not a clone operation.
Any initial restore exercise must target ONLY the independently verified test
D1 containing synthetic data, never old Sites/member databases. Local SQLite
success and provider documentation alone are NOT production restore evidence.

## Exact external gate and next execution

The environment has no Cloudflare API token/connection or Cloudflare MCP tools;
its enforced outbound policy lacks api.cloudflare.com and www.tpex.org.tw. Do not
try OAuth loops, copy a token from another service, or bypass that policy.
The following existing target identifiers are owner-reported, not API verified:
- account f3daff96c8ef17ca3dc70c3ef051546e
- D1 stock-lens-market-test / bdcfcca3-b13e-4fd4-95aa-62d370a53565
- Worker stock-lens-market-data-test / binding MARKET_DB

Needed now: a supported Cloudflare connection in the execution environment and
permitted outbound access to those two hosts. Credentials must be configured via
protected environment/connection settings, never chat/GitHub/files. First use
read-only account, D1 ownership/schema/usage and bookmark checks. Do not read or
print credential values. No production Writer approval is requested prematurely.

Once connected and ownership/empty isolation verified, reuse existing disabled
test deployment plan; all three switches stay 0, no Cron or public URL is added.
Only then separately scope test schema/synthetic restore operations as applicable.
Do not connect either app to it until real datasets, authenticated Reader payloads
and restore receipts pass. A published immutable version is the only shared data
source; there must never be independent Locked/Unlocked market ledgers.

Before requesting ONE formal cutover approval, present all of:
- exact storage/Worker/Site identities and candidate SHAs;
- actual SQL backup manifest, all checksums, test restore result and bookmark;
- exact single-date, market-separated batch plan and validated completeness;
- independently scoped Reader credentials (no old Site-wide/Writer token);
- force-update authorization/dedup/rate behavior and bounded scheduler plan;
- stop: 1102, auth/rate errors, checksum/date/row mismatches or any member write;
- rollback: stop new jobs first, point Readers back to the prior published version;
  never clear D1 or describe code rollback as database restoration.

Formal Writer, existing snapshot writes and schedules still require the owner's
explicit approval after this evidence exists. No such operation is performed here.


## Subsequent isolated execution (no Sites changes)

The owner has now confirmed the independent test D1 exists and returns a Time
Travel bookmark using Wrangler 4.151.2 on Windows. This is owner-supplied remote
evidence, not a completed restore. Do not ask the owner to repeat login/existence
checks. Codex Cloudflare access remains blocked separately.

Independent candidate branch `feature/market-official-local-recovery` adds a
Windows/Linux local runner around the existing Worker, HMAC, fenced Writer and
Reader. Saved official TWSE 2026-10-20 data was actually persisted to isolated
disk SQLite and reopened: 1243 records, immutable publication, complete Reader
row/root verification. Resume used zero source calls and zero job steps. The
existing encrypted backup/isolated restore passed against that real local data
(25 chunks / 809971 SQL bytes). This is local SQLite evidence only, and the
exercise key was ephemeral, not a retained operational backup. Full details are
in `market-data-service/LOCAL-OFFICIAL-RECOVERY.md` on that independent branch.

Neither Source v24 nor Locked v5 was deployed or changed. The independent service
is still TWSE-only and partial. It does not resolve production instrument-master
coverage, TPEx network access, production backup/restore, Reader transport grants,
or automatic updates. Existing PR #8/#9/#10 fixes remain candidates; do not claim
normal updates, force-update or schedules are restored.
