# Market history backfill / fund-flow correctness

Base: `ec6ec1e673c080d5e86147b575e3b51311f2c25f` (latest source).
Verification date: 2026-10-05, Asia/Taipei. No Deploy / Publish / Site mutation.

## Root cause

1. Historical maintenance was only called by post-close scheduled refresh, after an official current-day market existed. Native cron had not been activated. Thus a new D1 with only a latest snapshot could remain without usable history, particularly before 13:35.
2. The historical planner treated a date as incomplete until both markets succeeded. A blocked TPEx occupied the nearest batch slots repeatedly and starved older TWSE dates.
3. The UI had a global ten-frame acceleration gate; below it every bubble used Y=50 / acceleration=0. Above it the snapshot acceleration still used last-five versus previous-five rather than the selected period. Twenty retained daily dates were insufficient for the twenty-day versus previous-ten comparison.
4. A combined sector frame did not expose each market's coverage. Frame count was mistaken for verified calendar count; a partial exchange could be included in a longer period it did not have. Old or differently dated history must not be merged with latest rows.
5. TPEx direct failure requires an accessible, authorized official-data relay when the deployed Worker cannot reach TPEx. Source supported a fallback but this session has no configured relay credential. The actual production binding state is unknown, not proven missing.

## Actual D1 evidence and limits

The production Site complete URL, D1 binding and credentials were unavailable. The screenshots show only the truncated `.jacky-peggy-6679.chatgpt.site` host and a latest 2026-10-02 frame. **A single visible frame does not prove production D1 contains only one physical session. Production original day count remains unverified.** A text clarification requested the full URL; no reply was received while this work ran.

Built production Worker + real local SQLite/D1 starts at zero successful sessions. Deterministic official fixtures build calendars TWSE=30, TPEx=30 and real institutional readers for 2330 / 6488 each return 30 days. This verifies code/runtime behavior, not TPEx live upstream access.

Actual official TWSE MI_INDEX and T86 reports retrieved through the managed network during this session build **30** valid dates from **2026-08-20 to 2026-10-02**. Reports were cached only under `/tmp` for repeatability; official response dates and quote/institutional consistency are verified by production parsers. Those source reports are not a static application fallback and are not packaged into the deployed source.

The local official-data run has 31 stored valid daily sessions due to a two-date batch crossing the 30-day target; the ready calendar correctly exposes the most recent 30. It records holidays separately and never counts them as trading rows. A hole remains a hole and prevents claiming a complete contiguous window.

## Implementation

- `app/api/market-flow/route.ts`: per-market missing-date planner, 90 calendar-day candidate scope, reuse successful dates, separate official holiday proofs and failed-attempt retry metadata, independent calendar availability, per-exchange latest-30 date union. An older queued background job re-anchors under the shared write lease so it cannot replace a newer summary.
- `lib/market-history-backfill.ts`: persisted background job state, separate atomic D1 job lease, shared source write lease, resumable bounded batches, retry gates. Two batches of two dates, 15-second budget before starting another batch. Successful dates are not re-fetched or rewritten; expired/in-progress jobs safely resume. Completed legacy frame schema is rebuilt without redownloading successful dates.
- `worker/index.ts`: `waitUntil` on lightweight D1 reads, including before close, plus existing native scheduled handler. The HTTP snapshot response returns before background work. No schedule or credential was activated.
- `lib/market-refresh-lock.ts`: optional key for a separate background job lease; original canonical refresh lease remains shared across all sources.
- `lib/market-institutional-index.ts`: recognize separately persisted official closure proofs; still refuse to certify unknown outage as a holiday.
- `lib/sector-snapshot.ts`, `lib/star-map-snapshot.ts`: retain up to 30 dates per market (their union can be 60), carry daily sector totals separately by exchange and actual verified calendars.
- `lib/fund-flow-period.ts`: selected-period aggregation only for exchanges with complete verified history ending on the displayed date. X = 100 × sum(net estimated amount) / sum(turnover). Y = current-window strength minus preceding min(N,10)-day comparable-window strength. Missing prior turnover/history yields `null`, not fabricated zero.
- `lib/bubble-layout.ts`: robust p90 scale with monotone asinh/tanh transform; no random movement, no modification of raw amounts, sign and meaningful differences preserved. Tooltips retain raw strength/acceleration.
- `components/stock/fund-flow-map.tsx`, `market-hub.tsx`: use D1 calendars and selected-period daily frames, explain disabled periods and partial-market scope, declare unknown acceleration. Existing touch, smooth transitions, reduced-motion and layout retained. Multi-day breadth counts are labeled observation counts rather than unique stock counts.
- `app/api/market-history-status/route.ts`, `lib/market-source-proxy.ts`: read-only D1 counts/status plus binding presence and public endpoint diagnostics; never expose credential values.
- Tests, runtime/browser verification scripts, `config/MARKET_HISTORY_BACKFILL.md` and clarified `POST_CLOSE_SCHEDULE.md` document and exercise this behavior.

## Period completeness

Actual verified calendar days to enable interval: today=1, 5=5, 10=10, 20=20, 30=30. Star-map acceleration needs current N plus previous min(N,10): 2/10/20/30 for today/5/10/20. Thirty-day institutional analysis/ranking uses 30; a hypothetical thirty-day acceleration requires 40 and is not claimed complete. UI continues today/5/10/20.

## Verification

- New `tests/history-backfill.test.mjs`: **13/13 PASS**.
- Related regression/compatibility tests: **75/75 PASS**, zero failures. No unrelated large analysis suite was rerun.
- Production build: **PASS**; existing nonblocking vinext route-classification notice remains.
- Real local D1 + built Worker, both exchanges with explicitly labeled official fixtures: **PASS**, cold start, thresholds 5/10/20/30, 2330 and 6488, ranking, repeated reads/refresh zero duplicate daily writes.
- Actual official TWSE reports + built Worker + real local D1: **PASS**, 2330 has 30 days, ranking has 1,075 TWSE stocks. Today/5/10/20 each have **26 distinct Y coordinates and all four quadrants**. This does not promise every market day necessarily has all quadrants.
- Real Chromium 390×844: **PASS**, period enablement and switch changes actual values/positions, four quadrants, seven days disables 10/20 with a visible reason, missing prior history unknown/no NaN.
- Previous real touch/motion/reduced-motion Chromium checks: **PASS**.
- Cold HTTP read: 13.3 ms in official-data local run / 21.1 ms in fixture run, before background completion. Eight concurrent cached readers: 729.6 / 149.5 ms respectively; zero source requests. These are local measurements, not hosted-site latency promises. Simulated due intervals were advanced in local test D1; wall-clock backfill time excludes real one-minute scheduling waits.
- Two preexisting tests were adapted to the new truthful contracts: allow retry metadata on total source failure while prohibiting official daily writes, and distinguish stored valid dates from contiguous ready calendar count when an outage remains.

Structured results: `sites-source/reports/market-history-backfill-verification.json`.

## TPEx production blocker

Live requests to official TPEx dated reports and the old default Supabase host receive network-policy 403 in this Codex environment. This is not a demonstrated production Worker error. No production D1 day count, transport diagnostics or binding values could be read; therefore **TPEx live 6488 / thirty-day history remains unverified**.

If the deployed Worker still cannot directly reach TPEx, existing official relay contract requires `MARKET_SOURCE_PROXY_URL` and credential `MARKET_SOURCE_PROXY_ANON_KEY`, from an authorized Supabase stock-source service. Request uses `Authorization: Bearer <legacy anon JWT>` and `apikey: <same anon key>`; not a service-role key. Its deployed handler must support both dated kinds. Source contains that handler but this work does not deploy it or assume authorization to old secrets. Exact setup/provenance is in `config/MARKET_HISTORY_BACKFILL.md`.

TWSE works independently with truthful partial scope. Neither fake TPEx rows nor mixed-date history is introduced. TPEx cannot be marked fixed in production until the actual Worker bindings/relay access and official results are verified.

## Persistence / release

Save source to private `jacky450710/stock-lens`, branch `fixes/stock-lens-market-pipeline`. Export exact new commit to ZIP with latest clean patch and version manifest. Exclude node_modules, Git, caches/build output, temporary files, real environment values and credential-bearing historical diffs; retain complete source, lockfiles, build settings, regression tests and reports. Run credential patterns over all included contents and reopen/test ZIP before upload.

No production Site was touched. This commit is **not deployed**. No new Site, DB, secret binding or schedule was created.
