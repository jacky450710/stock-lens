# Source market repair candidate — no production writes

## Production evidence received from owner (2026-10-20)

Source `appgprj_6ac7d3e5dd448191a733e606cae4b7b2`, v24:
- inventory: READONLY_INSPECTION_BYTE_LIMIT; no usable complete inventory returned.
- TPEx price 2026-10-12 and institutional 2026-10-14: each one HTTP 302,
  official same-origin `/errors`, no redirect followed, identical Location hash
  `5b0bfdf29e4ca4537348dd2740b302895d81b002b45a91b84f6c6a8588d07302`.
- current derived candidate: 7424 rows, 5,973,528 UTF-8 bytes, effective date
  2026-10-16, partial. Both existing 3000-row / 1,500,000-byte caps exceeded.
  Historical rejection input was not preserved; originalCount remains unknown.
- Flag disabled at config revision 9. Deployment
  `appgdep_6ad72f4e16e88191bac4637ace599ec6` succeeded with env_set_revision=9.
  Owner then confirmed `READONLY_INSPECTION_DISABLED` in production browser.

No diagnostic was repeated, no Writer/checkpoint/publication/database changes
were executed. The diagnostic build remains installed: ordinary app/API access
is still disabled, not restored by turning the inspection flag off.

## Findings, candidate changes and evidence limits

The summary directly concatenated rows from independently latest price snapshots,
allowing 4–6-digit non-zero codes, without duplicate/conflict/date checks before
its price-map joins. Raw MI_INDEX/TPEx securities tables may contain instruments
other than ordinary equities. This is a demonstrated code defect, NOT proof that
all 7424 real rows are warrants, duplicates, or multi-day rows. No raw production
rows were supplied; exact market/code-length/duplicate composition is unverified.

The candidate defines the institutional summary scope as non-zero four-digit
ordinary-equity codes, matching existing institutional stock scope; source
snapshots stay untouched. It rejects mixed dates, conflicting duplicate quotes
and wrong markets; identical duplicates count once. It reports input/accepted/
excluded/duplicate counts, code lengths, date, source key and generation hash.
A synthetic 7424-input reproduction proves the defect and fix; its four accepted
stocks and 7420 excluded codes are NOT production statistics. There is no arbitrary
TopN truncation. Existing row/byte/integrity limits are unchanged. If genuine
ordinary-equity output still exceeds either limit, publication remains blocked;
a separately verified bounded partition/readback design is required, not larger
limits. This candidate does not claim that actual production output now fits.

Inventory uses four COUNT queries and two latest-market metadata queries only.
It never loads payload/chunk contents, including for >4MB fixture snapshots.
Snapshot recordCount and content validation remain unknown. summarySha256 hashes
metadata only; it is NOT a full content digest, immutable version guarantee, or
backup. It reports the pointer/date/version and hash scope explicitly.

Official source references:
- https://data.gov.tw/dataset/11370 (price download)
- https://data.gov.tw/dataset/11856 (institutional download)
The exact government-linked TPEx CSV URLs are pinned in
`lib/tpex-official-published.ts`. They are latest-file resources. A CSV is accepted
only with compatible columns, numeric/accounting validation and actual row dates
matching the requested date. It cannot backfill a different historical date.
The original JSON URLs/parameters are retained; a confirmed official `/errors`
redirect alone allows one CSV request, with manual redirects, no retry and no
third-party proxy added. 401/403/429/5xx/network/timeout do not select this fallback.
Reference-history lookup stops after latest-file date mismatch to avoid fan-out.

The official CSV content and JSON parameter contract could not be independently
retrieved by the available web client (403 / unsupported CSV content rendering).
The 302-to-errors symptom is proven; whether its underlying cause is parameters,
endpoint changes or network/access restrictions is still unproven. Mock CSV tests
establish safety/compatibility expectations, NOT actual official data success.

## Next authorized boundary

Only the flag-off configuration was published this round. Candidate repair code
is committed/pushed for review, NOT deployed; no Reader credential was granted.
Locked v5 and its member/Supabase services are unchanged.

Production Writer and scheduled updates remain prohibited. Required before any
market write:
1. Owner-controlled private encrypted destination and a market-table allowlist;
   no member/session/admin data or Secrets in backup.
2. Keep all Source writer entrypoints frozen; export bounded chunks with stable
   generation references, complete byte lengths, content hashes and manifest.
   Recheck all referenced versions/chunk hashes; fail if stability is unproven.
3. Restore the exact backup into an independently confirmed isolated database;
   verify schema, table/row counts, all hashes and dataset dependencies.
   Local SQLite alone does not prove production D1 recoverability.
4. Platform-supported original-D1 restore/import channel and rollback procedure
   must be demonstrated without a production restore. Code rollback is not D1
   restoration. Current Sites tools expose no proven backup/PITR/restore receipt.
5. Only then separately authorize one bounded Writer smoke batch/readback and
   independent validated market publication. Do not resume Cron or full replay.
6. Reader authorization for V2 remains a separate scoped-private-channel task;
   never copy a Writer/Site-wide dispatch token or bypass membership checks.
