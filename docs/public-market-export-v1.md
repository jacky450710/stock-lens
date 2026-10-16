# Public market export V1 — Source only, disabled by default

Target: `appgprj_6ac7d3e5dd448191a733e606cae4b7b2`, logical D1 binding `DB`.
Endpoint: `GET /internal/market-data-export`. No upstream fetch, D1 write,
DDL/migration, export storage, full database enumeration or automatic job runs.
This feature does not approve `PREMIUM_WRITER_SMOKE_BACKUP` or resume scheduling.

## Explicit allowlist

| Dataset | Exact tables / scope |
| --- | --- |
| `official-quotes` | One published `data_snapshots` key `official-price-day:TWSE:YYYY-MM-DD` or `official-price-day:TPEx:YYYY-MM-DD`, and only its referenced `data_snapshot_chunks` generation |
| `institutional-snapshot` | One published `institutional-history:market:TWSE:YYYY-MM-DD`, `institutional-history:market:TPEx:YYYY-MM-DD`, or `institutional-history:official-v1`; same two scoped storage tables |
| `etf-holdings` | One published `etf:holdings:CODE`, only the existing hot 10 codes; same two scoped storage tables |
| `market-derived` | One published `market-heatmap:…`, `market-flow:summary:…`, or `market-flow:history:…`; same two scoped storage tables, strict key-character/length validation |
| `etf-master` | `etf_master`, listed records only, all explicitly named columns |
| `etf-production-universe` | `production_etf_universe`, complete pairs only, all explicitly named columns |

All other tables are unsupported, including membership/auth/admin data. Raw
`market_snapshot_jobs`, `etf_backfill_jobs`, their tokens/work payloads and free
text errors are **not exported**. These mutable operational checkpoints are not
needed to restore the selected public market records and are not approved for
export. Publication pointers/version metadata are included. Institutional
materialized history is not scanned; select its published dated snapshot instead.
No new whole-market classification or source-fetch path is added.

Schema drift (including a new column) blocks export instead of dropping columns.
The manifest contains the actual allowlisted table CREATE SQL and explicit column
and primary-key descriptions. Its `schemaHash` covers that description. Physical
D1 database UUID is not exposed by the platform; binding is not a UUID.

## Owner authorization: NOT enabled by this release

Both new settings are non-secret server-side configuration, absent = denied:

* `PREMIUM_MARKET_EXPORT_ENABLED=1` — owner must explicitly approve enabling.
* `PREMIUM_MARKET_EXPORT_ADMIN_IDS` — comma-separated **platform-verified,
  Source-Site-scoped** `oai-authenticated-user-id` values, not emails, Locked IDs,
  ordinary member IDs or browser-supplied IDs.

Use the existing server-only `PREMIUM_DATA_SYNC_KEY` for domain-separated cursor
HMACs. No new Secret is required; missing existing key blocks access. Do not place
this key in a browser, URL, repository, log, or exported manifest. A Sites service
dispatch token alone does **not** satisfy the administrator-ID check. The trusted
identity header must be supplied by the authenticated Sites dispatch boundary;
do not expose a direct Worker URL where callers could forge platform headers.
No existing member/session or Jacky Admin handler is called or changed.

Before enabling, the owner must approve a private encrypted storage destination,
retention/access policy and actual production data transfer. Leave this feature
disabled until then. No public download links or GitHub backup storage. Do not
grant access to every editor or infer owner privileges from email addresses.

## Read protocol and resource boundaries

1. A same-origin authenticated administrator requests
   `?action=start&dataset=official-quotes&key=official-price-day%3ATWSE%3AYYYY-MM-DD`.
   Roster requests need only `action` and `dataset`. No arbitrary table/SQL param.
2. Keep `start.json` locally. Continue **sequentially** using
   `?action=next&cursor=<returned opaque signed cursor>` until `kind=complete`.
   Save each `kind=chunk` response as `000000.json`, `000001.json`, …; save the
   completion response as `complete.json`. Never log cursors or response bodies.
3. Every response is private/no-store and has no permissive CORS. Foreign origins,
   ordinary users, missing IDs/config, tampered/expired cursors and write methods
   are rejected. Cursors expire after one hour; reauthorization occurs per request.

Each next request emits **one row fragment**; fixed primary-key keyset pagination
has no OFFSET. Large payloads use `hex(substr(CAST(payload AS BLOB),…))`, at most
8,192 source bytes per response. Byte fragments may split a UTF-8 character; only
the offline restore decodes the concatenated bytes, losslessly. SQL never returns
the complete large JSON. Scalars are limited to 8,192 bytes (oversize fails, never
silently truncates). One in-flight export request per Worker isolate, up to 10,000
rows/table, 20,000 fragments/export, bounded cursor/URL sizes, maximum two tables.
No unbounded loops, fetches, retries, background continuation or response buffering
of the full dataset. Operation elapsed time is checked against 5 seconds; this
does not claim cancellation of an in-flight D1 query or a measured Worker CPU cap.
All row selection uses existing primary-key indexes; no history-wide date scan.

Same cursor may be retried: no writes occur and unchanged input yields the same
chunk. On 409 version/source/schema/length errors stop and discard that incomplete
export. On 429 busy stop parallel requests; do not flood/retry automatically.
Logs include only export ID, allowlisted dataset label, completed row/chunk counts,
elapsed time and safe error code. No data contents, user identity, SQL, credentials
or checkpoints are logged. Platform logs provide operational audit; no audit
records are written into production D1.

## Hashes, counts and consistency

Canonical JSON = sorted object keys (JavaScript UTF-16 key order), array order
unchanged, finite numbers serialized by `JSON.stringify`, UTF-8 without BOM or
whitespace. Raw stored JSON strings are retained byte-for-byte, not reserialized.
Each chunk checksum is SHA-256 of canonical `chunk`; byte length is UTF-8 length
of that exact canonical text. An explicit payload byte length also accompanies
every fragment. Chain: `SHA256(previousHex + ':' + chunkSha256)`, starting `''`.

The completion manifest contains Source ID, dataset, observed snapshot version,
effective trade date, schema/hash, physical storage-row count, chunk count/hash
chain, capture/completion times, export ID and `manifestSha256`. Hash this manifest
without its own `manifestSha256` property. Record count refers to exported storage
rows, not a parsed quote/holding count. For mixed-date roster data, the manifest
effective trade date is null; each original row retains its own dates.

Offline restore expands `chunkSha256` to the complete ordered per-chunk hash list,
retains the server manifest hash and chain root, and computes a new manifest hash.
This avoids carrying the full checksum list or dataset in Worker memory/cursors.
Hash validity demonstrates content integrity, **not authenticity of an untrusted
file or a full production backup**. Keep the HTTPS responses in approved storage.

**Always `consistency: unverified`.** Captured publication-pointer observations,
per-row metadata, terminal row counts and schema checks detect several concurrent
changes, but cannot detect every same-length mutation or guarantee an immutable,
retained generation across requests. Old chunks can be cleaned up by the existing
writer. Missing chunks, changed pointers, counts or row metadata abort; no claim
of a cross-table transaction, point-in-time snapshot, PITR, or Writer readiness.

## Offline isolated restore

Node >=22.18, private local filesystem; no network or hosted DB is accessed:

```sh
node scripts/market-export-restore.mjs PRIVATE_EXPORT_DIR NEW_LOCAL_DB_PATH
```

The destination must not exist; the CLI refuses existing databases, uses mode
0600, and creates only the selected tables. It verifies schemas, chunk order/hash,
fragment/total lengths, complete row count, manifest/hash chain and SQLite readback
and integrity. It writes an expanded manifest alongside the new local DB. A failed
restore is incomplete, not a backup; keep it isolated and discard it.

Programmatic repeat import defaults to `reject` and rolls back on duplicates;
`verify-identical` is explicit and accepts only byte-identical existing rows.
Changed rows are never overwritten. This is not a production restore command.

Focused tests use **local fixtures only**, including >25-fragment Unicode JSON,
multiple stored chunks, full roster rows, constraints, corruption, duplicates,
schema drift and authorization failures. Passing these does not mean a production
export or production D1 restore has run.
