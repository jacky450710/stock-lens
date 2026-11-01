# Source v65: dated institutional redirect and bounded recovery

## Evidence and root cause

Actual existing Source v64 Worker logs identify stock3443, through2026-10-30, and dated T86 failures `OFFICIAL_PUBLIC_HTTP_307` for08/04,05,06,07,10,11,12,13,14,17,19. Successful requests also reached08/18 and subsequent dates. Thus requests already reached the beginning of the60-session window;48is not a proven hard record limit. The100-record log cap prevents identifying every missing session or proving the twelfth failure. The redirect Location was not recorded previously, so the actual redirect destination remains unverified.

The historical public reader rejected all307responses, whereas the latest institutional path already used the guarded official redirect adapter. Historical TWSE T86 now uses that same adapter: at most one HTTPS same-origin redirect; credentials, external hosts, authentication/challenge and error pages are never followed. Original query parameters are retained. A wrong-date body still fails day normalization. Safe TWSE redirect metadata was added without query values or response bodies.

Existing TPEx evidence includes OpenAPI302as well as legacy endpoint failures; this does not prove PHP retirement. Compatible Headers already apply. No request from Codex is represented as Sites HTTP evidence.

## Changes

- Source analysis enrichment can process at most12unique missing dates as three4-date pages with concurrency2. It starts an additional page only within1.5seconds of the original start, reserving up to7seconds for the next page. Slow responses therefore retain the original bounded page size. Successful progress is retained after each page through the existing6-hour Cache API mechanism, not D1. There is no unattended background scheduler.
- Public/HMAC history pagination remains4dates. No Locked35contract, membership, signature, quota or UI change is needed.
- A failed date does not prevent remaining dates in the bounded plan from being attempted. Missing rows remain missing, full-period totals/914 remain unavailable, partial totals stay labelled. No zero rows, invented holidays or substituted dates are generated.
- After the existing two price OpenAPI routes both reject with the known error-page redirect, one fixed dailyQuotes JSON request is allowed.403still permits only the original close OpenAPI backup;429/network/schema failures do not start new fallback chains. Latest institutional OpenAPI error-page redirects can use the fixed modern dailyTrade route. Both require the requested completed date.
- Existing modern dailyTrade requests now include sect=EW and empty id. Dated history may use the existing institutional OpenAPI only when its actual publication date equals the requested historical date. Explicit aaData is accepted only with the existing24-column schema, exact date and complete reported record count.
- tradingStock monthly history already used the requested modern URL and parameters. It is preserved; no unverified replacement was necessary.
- Modern dailyQuotes is truthfully labelled as that source, never as OpenAPI. Its Change is not forged into the old OpenAPI proof contract. Color is available only after matching an independently dated official prior close; special/unknown Change remains unavailable. Approved modern sources may reuse the existing short edge cache only with exact source/date/parameter matching. Turnover is never price multiplied by volume.

## Verification

Source existing regression228/228; new targeted8/8; actual isolated Source64/65 + existing Locked35 HMAC/Gateway/member contract18/18 (including two parent cases). Build PASS. TypeScript127existing diagnostics, zero new (command exits2); Lint1667errors/194warnings, zero new (exits1). Comparisons use exact formal v64 source and the same installed dependencies, ignoring shifted line numbers, not merely comparing totals. Diff check PASS. Exact commands and compressed logs are attached.

Real retained T86 raw bodies cover60sessions through2026-10-22. The48→60test uses those real bodies, with synthetic307transport responses and same-origin locations. It is not a live08/04→10/30production backfill.59/60failure preserves the missing date and null full-period total. New TPEx JSON/aaData tests are explicitly synthetic schema/transport checks, not real OTC market coverage. Production redirects may still reject or fail.

No SQL/schema/migration/hosting/binding/environment changes; no D1write, Writer/Automation activation, new source, key or external service. No frozen PR62change. Locked remains v35. Owner authorized Source publication; backup/pending-migration platform evidence remains unknown under the prior explicit release decision, not newly verified.

## Release and rollback

Push this exact candidate to GitHub PR73and the existing Source native repository, build/archive it, and publish privately with the unchanged Revision23. Record actual saved version/deployment metadata after publication separately. Rollback code target is Source v64 /856bf4ac0068a25d86e485809f3bace95c57d9ed; cache is optional and bounded, with no database rollback needed for these code changes. Official D1 safety receipts and platform deployment side effects are not inferred from this code diff.

Until actual post-release Worker results or authenticated UI evidence show complete data, production60/60and TPEx market recovery remain NOT_VERIFIED. No Safari/browser tool is available; do not claim phone acceptance.
