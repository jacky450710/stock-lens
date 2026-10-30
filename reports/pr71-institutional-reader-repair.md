# PR71 directed institutional persistence / Reader repair

Base bfffba0352f5d8da9ece16cfd63ae43104e1815d. Branch fix/institutional-history-recovery. Only Source institutional storage normalization, Reader, institutional detail selection and corresponding tests changed. No changes to news/member/ETF/heatmap UI, Locked code, official Provider/Header defaults, D1 schema/binding, migrations, production settings/Secrets or Writer/Automation enablement.

## Original failures / classification

Re-ran original16targeted failures at the exact base, plus the independent-source-date case; all17 original failures captured. Full sanitized stack, original location, root cause, replacement and result for EACH case are in `pr71-institutional-reader-validation.json`. Raw log hashes are retained there; bundled data-URL source text is replaced by an explicit marker while preserving stack line/column positions. No real credentials/member information is recorded.

| Original case | Original error | Classification / fix | After |
|---|---|---|---|
|2330 /2303 /2383 /2317 /6488 persist40day cases (five separate records)|SOURCE_DIAGNOSTIC_WRITE_BLOCKED|OBSOLETE_CONTRACT: seed60synthetic sessions directly in isolated SQLite; read with actual persisted-table Reader and verify exact60/20/10/5/3 sums, integer shares, no mutation|5 PASS|
|one FinMind request persists40sessions|SOURCE_DIAGNOSTIC_WRITE_BLOCKED|OBSOLETE_CONTRACT: verify legacy refresh remains denied BEFORE network, Reader retains isolated60day store; no unauthorized FinMind request|PASS|
|missing recent observation|array/total assertion mismatch|Active contract: expected-window boundaries unchanged; partialTotal remains visible, complete total and914 verdict remain null|PASS|
|zero/one observation|legacy all-period-partial assertion|Active contract: one confirmed day can satisfy1day; all multi-day windows stay partial, no complete total|PASS|
|incomplete later rows downgrade prevention|Writer-blocked setup|Isolated complete-row setup; incomplete later row cannot replace complete data; contradictory complete duplicate rejected|PASS|
|provider failure retains40days|Writer-blocked setup|Reader never contacts provider and retains all60seeded dates with zero mutations|PASS|
|Reader/detail single-day downgrade|Writer-blocked setup; new direct repro:1row instead of60|Fix actual `detailSnapshot`: merge retained/fresh day arrays, recompute flow/count from actual rows, carry explicit calendar proof|PASS|
|partial UI coverage|obsolete exact text|Assert actual coverage and partial status; no component/UI edit|PASS|
|official daily backfill persistence|SOURCE_DIAGNOSTIC_WRITE_BLOCKED|OBSOLETE_CONTRACT: actual normalizeTwseDay validation remains; old Writer denied, zero DB changes|PASS|
|30day persisted-calendar finalize|SOURCE_DIAGNOSTIC_WRITE_BLOCKED|OBSOLETE_CONTRACT: isolated60session fixture/readback, certified calendar and exact multi-window sums|PASS|
|ranking initialization persistence|SOURCE_DIAGNOSTIC_WRITE_BLOCKED|OBSOLETE_CONTRACT: native validated institutional read-through TWSE succeeds independently of TPEx302, zero mutation|PASS|
|latest TWSE persistence while TPEx fails|SOURCE_DIAGNOSTIC_WRITE_BLOCKED|OBSOLETE_CONTRACT: existing read-through publication, no historical-date fan-out, TPEx403 independent, saved snapshot byte-identical|PASS|
|source-specific dataset dates|SOURCE_DIAGNOSTIC_WRITE_BLOCKED|Active Reader contract: isolated seed (independent1101 avoids prior2330 fixture's newer rows), dates remain per dataset, zero mutation|PASS|

Application Writers remain blocked. Direct SQLite INSERTs are explicit test-fixture setup, not application Writer success or production D1 proof. OBSOLETE_CONTRACT cases are replaced by real read-only/fail-closed assertions, not skipped/deleted.

## Independently reproduced actual code defects

The SAME new contract tests were run against base production modules in a detached local worktree:4/4 fail before, pass after. No test substitution of the actual Reader/detail logic:

1. Cached60days plus fresh1day: original `Math.max(historyDays)` said60 while data array used `fresh.institutionalHistory` (length1). Now merge arrays before recomputing count/flow.
2. Price bars/candidate dates were being treated as verified institutional calendar. Now only explicit `calendarVerified:true` certifies stored dates; unknown legacy calendars remain partial. Price bars do not repair missing institutional rows.
3. Complete contradictory same-date data silently overwrote prior rows. Now conflict fails closed, incomplete input preserves complete prior values.
4. Aggregate latest row with a wrong market could enter a stock Reader. Now market mismatch rejected.

`institutional-reader-integrity.test.mjs` additionally verifies actual retained official60T86rows, a missing actual institutional session with a corresponding price bar, Source Reader no network, and no SQL mutations. Real2330/1802/1303 retained rows are used for their own symbols; synthetic five-symbol tests are separately labelled. Source/Locked/HMAC and60/20/10/5/3 plus914 regressions run unchanged. New calendarVerified metadata is additive; no HMAC/auth/quotas changed.

## Commands / results

Targeted17/17:
```
node --test --test-name-pattern='OBSOLETE_CONTRACT|missing recent observation|zero observations|incomplete later provider|provider failure retains|reader and detail snapshot|partial UI|each stock dataset' tests/stock-detail-round2.test.mjs tests/v2-runtime-blockers.test.mjs
```

Related203/203 (actual Locked candidate at /workspace/work/locked-institutional-history-recovery):
```
STOCK_LENS_LOCKED_CHECKOUT=/workspace/work/locked-institutional-history-recovery node --test tests/institutional-reader-integrity.test.mjs tests/institutional-recovery.test.mjs tests/institutional-periods.test.mjs tests/institutional-history-completion.test.mjs tests/tpex-resume-integer.test.mjs tests/official-analysis-datasets.test.mjs tests/flow-analysis.test.mjs tests/fund-health-beta.test.mjs tests/institutional.test.mjs tests/institutional-anomaly.test.mjs tests/institutional-resonance.test.mjs tests/tpex-round1-recovery.test.mjs tests/tpex-provider-wiring.test.mjs tests/tpex-request-headers.test.mjs tests/tpex-header-experiment.test.mjs tests/official-online-market.test.mjs tests/twse-crossday-reference.test.mjs tests/otc-change-reference.test.mjs tests/data-integrity.test.mjs tests/market-daily.test.mjs tests/source-market-repairs.test.mjs tests/market-source-locked-integration.test.mjs tests/market-reader-source.test.mjs tests/market-reader-etf-readonly.test.mjs
```

`npm run build`:PASS. `npx --no-install tsc --noEmit --pretty false --incremental false`:127existing diagnostics,new0 (normalized exact match). `npm run lint`:1668errors/194warnings vs base1670/196,new0 by per-file/rule/message comparison. `git diff --check`:PASS. Tests/build ran with offline npm, metrics disabled and execution-only external HTTP guard; no real market HTTP or Sites request. Generated untracked test bundle artifacts removed before lint, never deployed.

No global all-project PASS claim: unfiltered two-file legacy suite still contains unrelated news/member/ETF/heatmap/old publicPOST failures. Their current exact count and names are in the validation JSON; those prohibited modules were not repaired or reclassified as successful.

## Production state

No merge, Sites Save/Deploy, D1 operation, migration, environment/Secret change, Writer/Automation enablement. No new authoritative official history or production persistence was generated. Original D1 recovery/migration safety block remains unchanged. This commit is CODE_VERIFIED / OFFLINE_TESTED for covered cases, NOT formal D1 or Sites Runtime verification.

SITES_RUNTIME_NOT_TESTED / BLOCKED_PRODUCTION_SAFETY.
