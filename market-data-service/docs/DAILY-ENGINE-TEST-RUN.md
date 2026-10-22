# Daily engine: independent test candidate, not production activation

No UI work, Sites deployments, member access, production D1, Writer or Cron changes are part of this candidate. Existing test Worker and its immutable 10/20 publication remain the rollback source. Cloudflare operations have NOT been executed from Codex: no Cloudflare credential is bound and api.cloudflare.com is not in its supported outbound policy.

## Implemented execution path

- `/update/run`: signed **updater** role only, 2 requests/minute. Dataset/day job ID is deterministic. Each call performs one fetch or one 25-row write/verification checkpoint. Never send this key to a browser or Sites until a separately approved BFF rollout.
- Existing `TWSE:price` jobs/quotes/publications are preserved. Additive migration `0003_dataset_publications.sql` supplies separate TPEx daily / TWSE institutional / TPEx institutional journals, rows and immutable publications. 0001/0002 remain unchanged and already applied; Wrangler applies only pending 0003.
- Date selection uses Asia/Taipei and real official payload dates/status. The after-close window permits checking; it never proves a trading session/publication. Empty official publication stays pending, 429/5xx/network/timeout back off 15 minutes, at most 16 fetches. Schema/accounting errors and error-page redirects stop that dataset. Calendar coverage remains unverified: holidays are never falsely labeled published.
- The bounded manual backfill window is 20 calendar days, one explicit date per job. No all-market unbounded replay. Rotation continues old active checkpoints, skips terminal datasets and source cooldowns. Failure in TPEx cannot roll back or block a valid TWSE publication.
- New institutional snapshots retain shares, date and all group accounting checks. TPEx's existing permissive parser is preceded by strict full-group buy/sell/net checks, so missing fields cannot silently turn into zero. All snapshots are partial until full security universe coverage is established.
- Fetch/write/verify/publish transitions use current lease tokens and database expiry. Atomic D1 batches assert live lease and expected change counts. A sealed root can be published only with complete row readback and verification. Old workers cannot complete a successor's job or leave half-publication.
- `/v1/dataset`: authenticated reader role, bounded keyset pages pinned to generation/root/date. `/v1/update-status`: job ID/stage/attempts/errors/completion time and per-dataset observed success rates, never raw input or credentials. Business reads are SELECT-only; existing HMAC authentication persists its nonce/rate security counters.
- Every published day is retained separately. Price and institutional dates stay independent; no new price date is applied to an old ranking. Previous-close/indicator joins require trusted adjacent publication/history and company-action consistency. No guessing from an older close; no fake intraday/adjusted bars.

## One owner-local test continuation

Use the existing Windows checkout; no login, dependency reinstall, old migration re-execution, key rotation or re-verification of 10/20 is requested. Update this branch once, then:

```powershell
git fetch origin feature/market-daily-engine-acceptance
git switch feature/market-daily-engine-acceptance
node scripts/run-daily-engine-test.mjs --env test --ack-isolated-test-write
```

For an existing ZIP checkout without Git, `releases/daily-engine-test-update.zip` contains only the 19 changed code/test/doc files plus an installer and checksums (about 50 KB), not a project redownload. Download from the final pinned GitHub commit, expand outside the service, run `Install.ps1 -Target <existing-market-data-service-folder>`, then the same Node command. Installer verifies every file and known pre-change hashes before copying, keeps a local code rollback copy and stops on unexpected local edits. It never touches secrets, data or Cloudflare. The PowerShell installer is prepared but not executed on Windows here.

Run in `market-data-service/`. The script has a hard-coded independent test account, Worker origin and database ID. It asks privately for the existing TEST Reader key and a distinct new TEST updater key you keep in your password manager; never send either through chat. ADMIN_KEY and READER_KEY are not changed. UPDATER_KEY is the only new secret.

This is a new **current-data** backup required for additive 0003, not a request to redo the historical empty-database exercise. The script exports the existing test D1, validates/recreates it only in isolated SQLite, DPAPI-encrypts/readbacks, and stops before migration on any failed check. A Time Travel bookmark alone is not accepted. Writer must be quiescent for backup; schema or row-count drift stops the operation. The backup includes new dataset tables when present and still supports legacy five-table manifests.

After backup it applies only pending migrations and deploys the candidate with SERVICE_ENABLED=1, official fetch enabled, fixtures disabled, DATASET_ENGINE_ENABLED=1, **ENGINE_SCHEDULE_ENABLED=0, DAILY_UPDATE_ENABLED=0, TEST_SCHEDULE_ENABLED=0, empty Cron**. No disabled intermediate deployment interrupts existing Reader traffic. Secrets are preserved. At most 500 updater calls / four hours, spaced 31 seconds to respect the role rate limit; timeout/auth/rate errors stop, no network retry storm. Successful datasets are read back with full row/root checks. TPEx failure is reported partial, never relabeled successful. Private receipt: `.local/daily-engine-test/receipt.json` (never commit it).

The command is prepared and locally checked, not executed on Windows in this session. Windows DPAPI and the actual remote publication remain owner-local acceptance, not inferred from Linux SQLite.

## Conditional activation / rollback proposal (NOT executed)

Resources: only account `f3daff96c8ef17ca3dc70c3ef051546e`, test Worker `stock-lens-market-data-test`, D1 `bdcfcca3-b13e-4fd4-95aa-62d370a53565`. No Sites Source D1 or member database.

1. Current-data backup/isolated restore -> additive 0003 -> Cron-off candidate -> one current day and bounded prior-day readback. Retain current deployment `97ca4b79-5bc1-4232-b971-69579f96f2c3` plus private backup receipt.
2. Stop immediately on auth failures, date/amount/unit/hash/lease mismatch, quota/resource errors, backup inconsistency or evidence of any non-test resource. Never clear caches or remove publications.
3. Code rollback command, if necessary: `npx.cmd wrangler rollback 97ca4b79-5bc1-4232-b971-69579f96f2c3 --name stock-lens-market-data-test --config wrangler.remote-test.jsonc --env test`. Verify that the returned deployment really is the previous version with empty Cron. This is code rollback only. Leave additive tables/new verified days intact; the pinned 10/20 publication is immutable. Never treat this as D1 restore. Data recovery is a separate approved operation using private validated export/Time Travel and an isolated destination first.
4. Only after remote manual execution and recovery evidence pass, separately approve a time-bounded **test** schedule: one tick/minute, `* 8-15 * * 1-5` UTC (16:00–24:00 Taipei), `ENGINE_SCHEDULE_ENABLED=1`, `DATASET_ENGINE_ENABLED=1`, future TEST_SCHEDULE_UNTIL. Timer performs checks; only official validated data may publish. No Cron configuration is added here. A missed/incomplete day stays visible and can resume later; holiday/calendar uncertainty does not create a false successful day.
5. Record at least ten actual consecutive official trading sessions per market/dataset: expected calendar date, official publication date, attempt count, start/finish times, root/count, HTTP/error reason, failed/successful state, Reader parity. `/v1/update-status` deliberately always returns `tenTradingDayAcceptance: not-certified` and `commercialReady: false`. Synthetic ten-day tests cannot satisfy this gate. Independent hosted monitoring/alert delivery and the official exchange calendar must still be configured/verified; console errors alone are not a proven delivered alert.
6. Source latest Reader and new dataset/ranking adapters require their own exact scope authorization, retained history/corporate-action checks, fail-without-charge validation and controlled cutover. No fixed-date switch or Source configuration is changed here. Existing 60m limitations remain; no claim of complete paid functionality.

## TPEx actual evidence and limits

Government datasets [11370](https://data.gov.tw/dataset/11370) and [11856](https://data.gov.tw/dataset/11856) currently list free, daily official CSV under OGDL v1 and link TPEx's OpenAPI specification. Their linked downloads are the same official paths already returning 302 in the deployed Worker. This session's documentation fetches of CSV/OpenAPI returned 403 from the browsing path; it is not proof of the Cloudflare runtime's status. No alternative was promoted based on third-party examples, no WAF/cookie impersonation or unknown redirect was used, and no paid data contract was activated. Legitimate runtime availability and redistribution/paid-product licensing must be confirmed before charging.

## Actual retained-official local acceptance

`node scripts/verify-engine-local.mjs <date> <retained-price.json> <retained-T86.json>` only accepts local files and stubs fetch to that exact retained TWSE response. It does not claim a new HTTP request.

For 2026-10-21, retained official payload SHA-256s: price `7324c8cb60b1e17607bd380292628774c25751b54a7ce98dae154cdf1a04aaab`; T86 `2fb5a876d54dd43b91268753d58eb6ab0b849a7e5594e336b57e803eb08c2f01`.

Actual local persisted/read-back counts: TWSE **1245 partial**, T86 **1235 partial**. 10/20 and 10/21 price publications also accumulated in the same isolated database, without replacing the prior day. Closed/reopened DB and chunk-encrypted SQL/isolated restore verified all schema/index/row hashes and publication roots. Encryption keys in this local test are ephemeral; this is a restore exercise, not a recoverable production backup archive. No remote write, site update or Cron enablement occurred. The last live TWSE remains 10/20, TPEx 10/08, owner-confirmed rankings 10/14.


## Windows counts-after fix (PR #20 follow-up)

Owner evidence: Wrangler 4.151.2, schema-before/export/schema-after succeeded; compound UNION ALL counts-after terminated with 3221226505 (`0xC0000409`). This is a Windows process fail-fast status in the launch chain, not a returned D1 SQL syntax error. It does not establish which binary/module failed or whether query load, runtime or local security software caused it. No stack-buffer defect is asserted from this code alone; no Windows reproduction occurred here.

Counts now use one bounded SELECT per allowlisted table, once, sequentially. Each response must have exactly one successful query envelope and one correctly named nonnegative safe-integer count matching the isolated restored export. The full table set must match before querying, including zero-row tables. Missing/duplicate/extra/malformed results, reported writes, failed queries or mismatches stop before DPAPI and before any success receipt/migration. No UNION, query retries or skipped counts.

Failures include the precise `counts-after-<table>` stage, signed/unsigned numeric exit code, hex code, allowed signal, output byte counts, elapsed milliseconds, platform/architecture and Node version. No stdout/stderr text, SQL arguments, environment, URLs, keys or backup content are logged. The outer engine runner preserves only this allowlisted child diagnostic in its existing private receipt and console output. If single-table queries still fail-fast, stop and retain this diagnostic; the root trigger remains unproven. A Windows Application Error/Windows Error Reporting event's application name, module name, exception code and timestamp can distinguish the crashing binary without collecting dumps or credentials. Do not change antivirus/security settings or add retries.

Update only the small existing ZIP package or this Git branch, then from the existing `market-data-service` folder run:

```powershell
node scripts/run-daily-engine-test.mjs --env test --ack-isolated-test-write
```

This repeats the backup that did not finish, retains `.local`, old exports and migration receipts, and applies only pending 0003 after every count plus isolated restore and DPAPI readback pass. It does not redo completed 0001/0002. No Sites, formal Writer or formal Cron action is added. Linux regression tests do not establish Windows DPAPI or the remote backup succeeded; owner-local completion is still required.

The replacement ZIP is cumulative: it includes the original candidate payload plus the counts helper and regression tests. It accepts exact file hashes from the prior PR #20 commit as well as earlier supported baselines; unexpected local code edits still stop installation. `.local`, database files, DPAPI archives and migration receipts are never installation targets.
