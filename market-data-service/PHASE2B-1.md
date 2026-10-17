# Phase 2B-1 — offline pre-deployment safety check

Historical Phase 2B-1 record. Account pinning and offline result semantics have
since been updated in [PHASE2B-2.md](PHASE2B-2.md); remote operations remain blocked.

No deployment, D1 migration/write, resource creation, Secret provisioning or Cron
activation is authorized. No Premium/V2/Sites resources are connected or changed.

## Verified locally

- Test Worker name: `stock-lens-market-data-test` (name availability is NOT known).
- `MARKET_DB` declares only `stock-lens-market-test`, ID
  `bdcfcca3-b13e-4fd4-95aa-62d370a53565` in `env.test`.
- Service/fetch/fixture flags remain `0`; public URLs and Cron remain disabled.
- Disabled Worker rejects requests before touching D1, including with no Secrets.
- Local placeholder DB remains separate. No SQL or runtime Writer changed.
- No implicit build command chains migrations, publishing or data writes.
- The wrapper still rejects test migration/dev/deploy and all remote flags.

`npm run preflight:test` is an **offline, fail-closed report**, not a deploy tool.
It exits 2 while identity/ownership/name availability remain unverified. It also
rejects an unset/inherited test account, the wrong D1 target and implicit build
hooks. Even a syntactically valid account ID is not online ownership evidence.
The account ID must eventually be explicitly pinned under `env.test`; it is
currently intentionally unset rather than guessed from the D1 UUID or Sites.

Validation: `npm run config:test`, `npm run typecheck`, `npm run build:test:dry`,
`npm run test:config`. No full integration suite is run because it applies a local
migration. Neither legacy build nor any `wrangler deploy` command is invoked.

## Current authorization boundary

At this check, the managed environment exposes no Cloudflare identity/credential;
the standard Cloudflare credential environment variables and checked Wrangler
OAuth file locations are absent. Only presence was checked, never secret content.
Cloudflare API/OAuth hosts are not in the selected environment's destination
allowlist. Consequently no `whoami`, D1 API or Worker list request was attempted.
There is no verified Codex Cloudflare login/deployment channel at present.

A local standalone Wrangler config does not prove which Cloudflare account owns
the D1. It also cannot prove the Worker name is unused in that account. Do not
describe either as confirmed until authenticated read-only evidence is obtained.
Do not deploy over an existing Worker with that name; an observed collision needs
owner review before proceeding.

## First owner-operated authorization step

On the owner's trusted computer (not this Codex environment), use browser OAuth
with **only account/user read scopes**:

```sh
npx wrangler@4.92.0 login --scopes account:read user:read
npx wrangler@4.92.0 whoami
```

These options/scopes are present in the installed Wrangler 4.92.0 CLI. Do not use
an unscoped default login for this read-only stage; it requests broader scopes.
This does not grant Worker/D1 write access and does not log Codex in. Never paste
a token, OAuth file, Cookie or full identity output into chat. Supply only the
non-secret 32-hex account ID after confirming the intended independent account.
Using the owner's Cloudflare dashboard, read-only inspect that account's D1 detail
page for the exact database ID, and its Workers list for the proposed name.

Owner-machine login will not fix Codex's destination allowlist. Later Codex access
would require a separately approved, scoped credential/network setup; alternatively
the owner can perform the later authorized actions on their trusted machine.

## Separate later approvals (none granted/performed here)

1. Authenticated account/D1 ownership and Worker-name collision readback; pin the
   approved account ID, with no resource changes.
2. Worker creation/deployment, disabled flags unchanged, no SQL/data operation.
3. Migration of only the explicitly confirmed test D1, no Writer/data smoke test.
4. Server-side app Secrets provisioning if needed for a later enabled service.
   The existing auth requires different >=32-character `ADMIN_KEY`/`READER_KEY`;
   keys remain server-side. They are not Cloudflare deployment credentials and
   are unnecessary while the service stays disabled.
5. Explicit bounded test-data write/readback approval and any deliberate flag
   changes. This must not be bundled with deployment or migration.

There is no command here that combines these steps. Cron and official fetching
remain disabled; no schedule activation is included in any of the above approvals.
