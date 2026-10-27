# Source #66 + minimal #68 integration / independent platform review

## A: engineering PASS (not a production fix claim)

Base: cdcb40dc710a3711db5c18e6373614267696dfe6 (#66). New branch fix/source-integrated-crossday. #62/#66/#67/#68 branches untouched. #68 is based on v61: its entire branch was not overlaid/cherry-picked.

#68 actual files: lib/official-online-market.ts (previousTwse, officialOnline), tests/twse-crossday-reference.test.mjs, reports/twse-crossday-reference.md, reports/twse-crossday-runtime-evidence.json. Dependencies: existing officialTradingCalendar, parse, priceIntegrity, official-fetch and isolate maps. Old reports/log samples are not candidate runtime code.

Only ported runtime changes:
1. Previous-day cache: maximum3 dated verified daily payloads,24h TTL; retain successfully parsed TWSE publication, only after anti-date-regression check.
2. Remove matching rejected previous-day promise, retaining existing bounded upstream retry, global throttle and singleflight.
3. If weekday predecessor is unavailable, consult existing verified official calendar and only request a different previous session. Failure never guesses a date/price.

No TPEx catch/log changes from #68, no global integrity weakening, no new diagnostics, no chart changes, no cache namespace/config changes. Every other #66 tracked file is byte-identical. Protected #62 Writer/checkpoint/lease/publication files are byte-identical to fixed9ac89a1 (hash receipt attached). Existing strict official Change must match close minus dated previous close. Wrong-dated response remains invalid. Prior cache is isolate memory, not durable cross-isolate storage; cold upstream failure can still be unavailable.

Locked #67 remains e6da16c7faa2554da91028c95089d55df938dbf8, clean. No Source response schema or HMAC change; actual #67 Reader is used in isolated compatibility replay. Source alone owns official enrichment; Locked need not implement or fetch a second reference pipeline. No pointless Locked commit/deployment.

## Precise tests

Original #68 combined15 tests pass on integrated #66. Added two boundary tests: same-day throttle/failed promise recovery and Monday->Friday. Retained official10/20->21->22 with2330/2308/2408 checks; holiday/synthetic boundary separately labelled; missing/wrong-date reference remains unavailable; old reply cannot roll publication back; TopN slices retain trust.

Affected suites36PASS/0FAIL: crossday+official-online, adjusted-p0-recovery, adjusted-window, Source/actual-Locked integration, built artifact safety. Locked actual PostgreSQL gateway PGlite suite4PASS/0FAIL. Total applicable40PASS. Two Production Builds PASS. No general hundreds-test rerun. Initial artifact checks started before dist build existed and returned3 ENOENT; rerun after builds all pass. Added retry-count assertion initially assumed one503 request, but existing official-fetch intentionally permits two; assertion corrected to respect the existing bounded retry (runtime untouched).

An extra legacy v2-membership suite was mistakenly selected:11FAIL with SITE_MEMBER_BACKEND_INVALID because it uses legacy local-D1/email backend, while locked#67 is intentionally PostgreSQL-only fail-closed. Those results are retained, not described as passed; no attempt to restore obsolete auth. The actual PostgreSQL gateway4-case suite passes. Thus this is not a claim that every repository test is green.

True retained sample coverage:1242 market records;1238 verified changes,4 unavailable;1084 catalogue heatmap rows, all1084 reference-verified. Not the current1091 universe. 1303/6949 adjusted8/9 paired retained windows pass;2330 remains unavailable without real adjusted evidence. SSR390px replay is not Safari/device acceptance.

Formal10/26->27->28 per-stock/full-universe coverage, current cold/warm isolate behavior, live Locked read and phone rendering remain NOT_VERIFIED. No official HTTP requested in this integration round.

## B: production safety PLATFORM_BLOCKED (read-only)

Fresh native metadata: Source v61 commit b48b938, Deployment appgdep_6ade8f4b6c9c81919a1f7ce6df3bee25, environmentRevision23; Locked v32 commit2533646, Deployment appgdep_6adce9771f9c8191a5f647ea0152c505. Both owner-private, no groups. Existing Source automation disabled; no Locked automation. Source updater key absent(default-off), recovery proof absent. Metadata is not proof of request-level stop or drain.

| Evidence | Status | Reason |
|---|---|---|
| Original Source DB full backup/export | PLATFORM_BLOCKED | No verifiable original-DB receipt supplied; supported tools expose only bounded readonly overview/rows |
| Actual isolated restore / per-table reconciliation | PLATFORM_BLOCKED | No platform restore receipt; no substitute SQLite or testD1 |
| Full schema/indexes/migration journal | PLATFORM_BLOCKED | Bounded viewer is not complete DDL/index/journal export |
| Pending migrations for exact candidate | PLATFORM_BLOCKED | No platform pending list/empty-list proof |
| Automatic hosted migrations on deploy | VERIFIED (documented mechanism) | Sites storage reference states hosted migrations apply before Worker upload; failed deploy may still apply them |
| Supported guaranteed no-D1-change deployment | PLATFORM_BLOCKED | No confirmed skip/no-pending guarantee for this exact originalDB/candidate |
| Formal CPU/RAM/D1 limits and execution evidence | NOT_VERIFIED | General Sites docs128MB isolate is not exact CPU/D1 quotas or measured formal candidate acceptance |
| Writer stop/drain | NOT_VERIFIED | Code/checklist exists and flags default-off; no active-invocation/D1-batch drain evidence |

Source hosting DB/Locked null bindings and schema files unchanged by integration; artifact noSQL/noCron checks PASS are local evidence only. They cannot establish hosted pending migrations or authorize production.

No repeated backup-tool exploration; no database rows/PII queried, no Secret values exposed, no support message sent. Case18294961 still needs an actual Sites operations response/evidence. Support must provide consistent originalDB recovery point, actual isolated restore/reconciliation, complete DDL/index/journal + exact pending migration list, runtime quotas and supported stop/drain proof. User authorizations remain separate from capability proof.

No Save Version, Deploy, formal D1 mutation, migration, Writer/Automation enable, settings/Secret or membership/HMAC changes. A PASS does not release B. Next necessary action: review this candidate; wait for platform receipts, then obtain exact-candidate deployment/Pilot authorization as applicable. Do not deploy until all gates are verified.

URLs unchanged:
- Source https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site/
- Locked https://stock-lens-deployment-probe.jacky-peggy-6679.chatgpt.site/

TPEx remains independent SOURCE_BLOCKED; adjusted data completeness not claimed. STOP.
