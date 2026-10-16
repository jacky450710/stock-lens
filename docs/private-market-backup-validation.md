# v20 backup storage and consistency validation (offline tooling only)

This change does not modify or deploy the Source runtime, enable export, access
hosted market/member rows, write production D1, alter Writer rules, or resume any
schedule. It reuses `marketReadonlyExport`, its v20 wire format and
`restoreExport`. No new dependencies, cloud resources, paid plan, R2 bucket or
Secret are introduced. The Source remains v20.

## Production identity: a separate release gate

The runtime endpoint is `/internal/market-data-export`. It is disabled unless
`PREMIUM_MARKET_EXPORT_ENABLED=1`. The server compares the Sites-scoped stable
`oai-authenticated-user-id` with `PREMIUM_MARKET_EXPORT_ADMIN_IDS`, and requires
the existing server-only cursor-signing key. Neither email nor dispatch service
token alone grants administrator access. Ordinary membership is not an export
permission.

Sites identity documentation says dispatch supplies authenticated identity
headers; the header in a browser request must not be treated as proof on its own.
The handler has no independent JWT/introspection proof. A local direct call with
a configured-ID header succeeds, so the unit test cannot establish the security
of the upstream proxy. Before enabling production export, verify:

1. Only Sites dispatch can reach the Worker. No publicly accessible direct Worker
   URL or alternate route bypasses that boundary.
2. Unauthenticated callers cannot inject an accepted identity header; an ordinary
   authenticated visitor cannot impersonate the configured owner by overriding it.
3. The owner's actual Source-scoped platform identity is the server-configured
   identity. A frontend ID, email, Locked identity or guessed value is insufficient.
4. An enabled **authorization-only, zero-D1-read** preflight is available for this
   test, or platform-provided evidence independently establishes these properties.

No production request with a forged identity or an enabled export was attempted.
Current status: **blocked, not a demonstrated production exploit**. The default
disabled guard remains the protection until the boundary/configuration is proven.
Do not expose any service/cursor key to a browser or put identity in a URL.

## Production version: not immutable yet

v20 captures the publication pointer and checks counts and row metadata between
fragments, but the observation version is not a content-addressed immutable
snapshot. `server-snapshot.ts` cleans up old generations. The existing batch
writer also has upsert paths for header/chunk records; there is no enforced
read-retention lease or database constraint making a published generation
immutable. Do not change these Writer rules merely to pass backup acceptance.

The adversarial local test updates an inline payload to a different **same-byte-
length** value without changing its pointer/date/timestamp. Pagination can return
mixed old/new fragments, and all output hashes still validate. The manifest
correctly says `consistency: unverified`. A second matching row count, an unchanged
pointer, two similar exports, an `approved:true` JSON, or a valid checksum is not
proof that all data belonged to one source version.

Minimum acceptable future consistency route (requires separately authorized
platform/application work): an actual source-side consistent read snapshot, or a
coordinated scoped write freeze plus retention covering **all** mutation/cleanup
paths for the selected generation. Bind its evidence to Source ID, dataset,
generation, manifest hash and the whole capture interval. D1 session bookmarks
alone are not claimed to be point-in-time transactions. The paused automation
alone does not stop visitor/manual writers.

The local test uses a real read-only SQLite connection and holds one read
transaction from before the first export page until after completion. It confirms
writes fail on that connection and the isolated source file is unchanged. This
proves a consistent **local fixture capture**, not that production D1 supports the
same mechanism across independent HTTP requests. The production manifest stays
`unverified`; the test adds a separate, clearly scoped local-evidence receipt.

## Storage and transport

No R2 is bound (`r2: null`). There is no existing verified private backup bucket or
owner-selected storage destination. The current Sites capability is authenticated
HTTPS JSON responses. Its database-inspection connector truncates large values;
do not use that connector as a backup transport. Dispatch service access does not
provide the required owner identity. No credential/cookie extraction or restricted
network workaround is authorized.

The minimum no-new-service storage option is an owner-controlled local encrypted
disk/private folder. Cost: no added service or software subscription; owner disk
space and retention remain the owner's responsibility. It is not an automatic
off-device disaster-recovery backup. A managed `/tmp` or workspace is not accepted
as the owner's durable storage.

`scripts/private-market-backup-store.mjs` is an **offline** API demonstrating:

* AES-256-GCM with a fresh random 12-byte IV for every object;
* authenticated object name/export ID to reject object substitution;
* key supplied separately in memory, never saved in the backup or logged;
* private owner-only directory (0700) and object files (0600), no symlink following;
* exclusive creation, file/directory fsync, no overwrites;
* bounded per-object size, ciphertext SHA-256 receipt and plaintext length/hash;
* GCM authentication and canonical-serialization verification before restoration.

Real deployment needs authenticated owner-browser collection over the existing
HTTPS boundary (or another approved server-authenticated transfer), followed by
encryption **before** durable storage. Keep live cursor tokens only in memory;
store only the start header, chunks, completion manifest and encrypted receipts.
The module is not a production downloader and does not introduce one.

The owner must choose durable storage and independent key custody/recovery. A
generated fixture key in memory only demonstrates cryptography; it is deliberately
destroyed when the test ends. No owner recovery key has been provisioned. Do not
use a Sites Secret, Fugle key, membership token or shared sync key as a backup key.

## Reproducible isolated test

```sh
node tests/private-market-backup.test.mjs
```

The test uses only synthetic, clearly marked non-sensitive records; it does not
claim official market provenance. Temporary SQLite files have only the two market
storage tables. The existing v20 exporter reads them inside a read transaction.
Every response (with authorization cursors removed) is encrypted into private
filesystem objects. A manifest binds ciphertext receipts, Source/dataset version
and the original export manifest hash. The test rereads, decrypts and verifies the
stored files, then uses the existing restore tool on a new isolated SQLite file.
It compares storage-row counts, whole reconstructed JSON bytes, payload SHA-256,
ordered chunk hashes, server/expanded/storage manifest hashes and integrity checks.
Temporary source/restore files, encrypted objects and fixture key are cleaned up.
Only an optional sanitized test report may remain outside the repository.

Negative tests cover wrong key, ciphertext damage, renamed objects, permissive
directories, symlink access, duplicate objects and modified file receipts. They
also retain the counterexamples for identity-header and version assumptions.

## Required owner actions before FIRST real backup

1. Authorize an identity-boundary/preflight verification that reads **no** market
   data and configure only the verified Source owner ID; keep export disabled.
2. Authorize the narrow consistent-read/retention solution after its impact on
   all mutation paths is documented. No formal data capture until it is verified.
3. Name the private local encrypted storage destination, choose retention and
   independent key/recovery custody, and authorize the authenticated encrypted
   transfer for one specific published dataset/version. No public links/GitHub.
4. Only after those conditions pass, approve one export, store its manifest and
   consistency evidence, and perform an isolated readback/restore. Turn export
   back off afterwards. A full D1 or membership backup remains outside scope.

Nothing here satisfies `PREMIUM_WRITER_SMOKE_BACKUP`, authorizes production
writes/restores, or enables daily updates. Its evidence must never be relabeled
as a completed production backup or automatic rollback capability.
