# Source-only read-only inspection publication — owner approval pending

This extends the existing GET `/internal/data-update` inspection operation. It
adds no route, Writer execution, lease, checkpoint, spool, D1 audit write,
publication, migration, service binding, credential copy or schedule. Reader
switches remain disabled. Existing Source access policy is preserved.

The current Source is v23 / `8f2276a4461745c0848946de0313b253ef77deac`,
configuration revision 7, project `appgprj_6ac7d3e5dd448191a733e606cae4b7b2`.
Its existing custom policy has one allowed account and no external visitors or
groups. Confirm the operator still has that access before publication. This
operation requires exact Source runtime mode `unlocked` and rejects any other
mode before legacy membership lookup/provisioning. Existing Origin checks are
preserved. It inherits the existing owner-private update boundary; it does not
establish a new V2 service grant or prove header-forgery protection for exports.

## Minimal requested formal operation

1. Publish this exact PR #7 Source commit using its no-migration artifact. Keep
   all existing bindings, Secrets, audience and scheduled state unchanged.
2. Set ONLY ordinary opt-in `PREMIUM_READONLY_INSPECT_ENABLED=1` on Source. It
   defaults disabled and is independent of both the Reader and Writer gates.
3. The owner opens the following Source-local GET URLs after publication, once
   each. They are not currently available diagnostic operations on v23.

   - `/internal/data-update?operation=inspect-readonly&dataset=inventory`
   - `/internal/data-update?operation=inspect-readonly&dataset=price%3ATPEx&date=2026-10-12`
   - `/internal/data-update?operation=inspect-readonly&dataset=institutional%3ATPEx&date=2026-10-14`
   - `/internal/data-update?operation=inspect-readonly&dataset=derived%3Amarket`

   The two TPEx dates match the blocked job cursors, so diagnosis uses the original failing request parameters rather than a guessed latest date.

   Source origin is the existing verified
   `https://stock-lens-v2-premium-preview-jacky.jacky-peggy-6679.chatgpt.site`.
   Use the existing owner browser session, never a copied service Token.
   Codex proxy CONNECT failures do not count as official HTTP failures.
4. Disable the inspection opt-in after collecting sanitized results. No Writer,
   publication or schedule recovery follows automatically.

## Output and limits

- Inventory: SELECT-only counts for four market-storage tables; latest TWSE and
  TPEx dates, per-snapshot row counts, source, hashes and validation state. No
  member table is queried. `consistency: unverified`, `backup: false` are explicit.
- Each TPEx request: exactly one official-host GET, 8-second timeout, manual
  redirect and no retry. HTTP status, content type and redacted Location metadata
  are returned; query values, credentials and market response bodies are omitted.
  A 302 remains a 302, not a successful dataset. A 200 parser result is not a
  publication/integrity acceptance.
- Derived inspection: reuses the exact summary preparation function with
  `publish:false`. Inspection dependencies limit it to two key queries and twelve
  snapshot reads (including chunk reads, at most 26 D1 queries), followed by one
  read of the old job. No 20-day replay or normalization/write loop is invoked.
  Reports row/byte bounds and integrity/publication rejection without calling
  `beginRowWrite`. Budget exhaustion returns an explicit error.
- It reports the CURRENT candidate only. The historical row-count rejection
  happened before durable input spooling; missing original input is not recreated.

## Backup, stop and recovery

There is still no verified production backup/PITR/restore receipt.
`PREMIUM_WRITER_SMOKE_BACKUP` and real export remain unconfigured. This operation
is therefore strictly read-only; it neither satisfies nor disables that gate.
The artifact must contain no SQL or migration declarations. Source schema,
public snapshots, member data and quota records must remain unchanged.

Stop on unexpected SQL write attempts, 1102, wrong Source identity/audience,
nonterminal deployment failure, unknown redirect/auth challenge, or resource
budget errors. Do not retry official requests. Disable the new opt-in and, if
necessary, redeploy the saved v23 code version. Code rollback is not D1 recovery;
none is claimed or performed here.

The V2 private Reader remains blocked separately: available Sites service access
uses a Site-wide token, whose Source path can invoke Writer operations. No
supported per-client read-only gate credential was found. Do not copy/rotate the
old token or enable V2 market reads. A platform-provided scoped private channel
or a separately approved supported read/write authorization separation is needed.
