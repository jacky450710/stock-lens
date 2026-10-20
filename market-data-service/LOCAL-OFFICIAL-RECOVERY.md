# Real official-day recovery runner

Continues the existing market-data-service. No UI or member changes. Windows
PowerShell and Linux use Node 24+, npm and curl; these commands require no Bash,
Python, Cloudflare login or Cloudflare credential. Run inside market-data-service.

```
npm run run:official:local -- 2026-10-20 --input "path/to/saved-official.json"
```

For a new completed trading date, explicitly request one official download:

```
npm run run:official:local -- YYYY-MM-DD --fetch-official
```

No retry, background polling, Yahoo/Fugle, Sites or Cloudflare API calls. This is
an actual disk-backed local market service execution, NOT a remote D1 operation.
The one live download uses the fixed TWSE URL; saved-input mode explicitly records
owner-supplied provenance and does not claim to have verified an HTTP response.
Fixture mode is disabled. All original date, header, OHLCV and completeness gates
apply; unsupported securities remain disclosed rather than fabricated or labelled
invalid. No modification to the shared Premium normalizer/gate is made here.

The driver calls the existing Worker with separate ephemeral Admin/Reader HMAC
keys, steps its fenced Writer with batches of 25, publishes only after verification,
closes the SQLite file, reopens it, then runs the existing authenticated paginated
Reader and row/root checksum verification. Keys are never saved or printed.
There is no listening network port or publicly accessible service.

Persistent state and receipts are in ignored `.local/official-run-YYYY-MM-DD/`.
Do not commit that directory. A date's directory cannot be overwritten. Resume:

```
npm run run:official:local -- YYYY-MM-DD --resume
```

Resume checks the archived source hash and the existing idempotency key. A
completed job is not fetched or written again; the Reader is rechecked. Failed or
resource-exceeded jobs stop. At most 200 steps are allowed per invocation. This
is local SQLite transactional behavior, not proof of Worker CPU/D1 billing.

## Executed evidence — 2026-10-20

Saved actual TWSE payload (previous official HTTP 200; no new download in this run):
SHA-256 `959b02b6d28ffc52b9880db20d2df822df7d74ec60820ecf8f54813862e8107f`.
1383 raw = 1243 validated + 9 missing OHLC + 131 unsupported numeric-only canonical
symbols. The latter contain 97 fund-family, 6 REIT-family, 1 ETN-family and 27
preferred-name/code patterns. These pattern labels do NOT replace an official
instrument master. Missing OHLC includes nonzero turnover in 2321 and 3018; it
must not be called zero trading. No prices are fabricated.

Actual disk persistence, immutable local publication and reopened authenticated
Reader: 1243 records; root
`ce5d4f04484e21a733b021e065f506efd2e701f527a7d174407a7e84f4f15f88`.
Version `e05c34aebe4e91e363278917a117f1bc8b1829d23038408dcdbddfd86cab5245`.
Second invocation resumed with zero source-adapter calls and zero job steps.
Completeness remains partial (dated previous reference and excluded securities).

The existing backup implementation was also exercised against this real local
database: 809971 SQL bytes, 25 AES-256-GCM encrypted chunks, isolated restore with
schema/index/trigger/count/content hashes verified. Manifest SHA-256:
`55b0b0868e7e217eea57842d727c4dbfe4fbd5e7a2c6f04f4d9adb8efab8b3ff`.
The exercise key was ephemeral, not retained. This proves the local encrypted
round-trip, NOT an operational retained backup, remote Time Travel restoration,
or recoverability of the Sites Source D1. No backup or raw payload is in Git.

## What is still required for remote operation

Owner has already verified test D1 exists and returns a bookmark using Wrangler
4.151.2. Do not repeat login or database-existence checks. Bookmark is not a
completed restore. Codex still lacks Cloudflare egress and credentials; that
cannot be solved by changing application code. Remote migration/deploy/write has
not run. The original test config remains disabled; all remote guard scripts
remain unchanged, including the original branch restriction.

Once an authorized execution environment is available, use only the verified
independent account/test D1. First inspect the existing test schema to avoid
destructive assumptions, apply only reviewed missing migrations, configure new
distinct Reader/Admin keys privately, and run one single-date bounded job. Do not
copy any Sites/Writer credential. Validate publication and Reader before wiring
either app to it. Test-D1 restore needs separate scoped execution; never restore
Sites D1 or overwrite the test database just because a bookmark exists.

TPEx CSV still needs a successful official response from an allowed environment;
no TPEx success is claimed. The independent MVP currently supports TWSE only.
Production Source writes, Reader scope expansion and Cron remain gated on the
owner's consolidated explicit approval. Local success does not remove these gates.
