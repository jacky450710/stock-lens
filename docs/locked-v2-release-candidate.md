# Locked V2 executable release candidate

Base: `f08ae8e5b8dd3a037c5af593d83aa12575386b9c`.
Target is the existing owner-private Probe:
`appgprj_6ad569d4c89c8191a573bd4568f3bcda`.

## Delivered code

Reuse the full integrated v23 analysis/UI. No component, chart, calculation,
membership SQL, password/session implementation, UUID Admin or schema was changed.
SHA-256 evidence verifies the v23 UI/math modules; all 10 migrations are byte-
identical to the security integration baseline. There is no synthetic application
entry, fake member or permanent Probe data-denial policy in this candidate.

The new immutable candidate identity and manifest bind exactly the Probe ID.
Missing DB, incorrect/missing mode and `unlocked` configuration fail closed.
Member registration/login/Admin can operate once its own DB exists. Market APIs
require a separate exact `LOCKED_V2_MARKET_READS_ENABLED=1` opt-in; it defaults off.
This flag does not establish remote Source authorization.

The existing protected intraday/fundamental/heatmap readers now identify the new
client instead of impersonating V1. Fundamental and heatmap outbound signatures
bind the Probe client; response signatures/source identity validation remain.
The existing Source-side verification rules are not broadened or deployed.
Current production Source therefore **has not been shown to accept these new
client requests**. A separately authorized new client grant and newly issued
credentials are required. No production dispatch/sync/Fugle key was copied.

The original per-stock trusted-cache analysis pipeline is retained. This does not
turn a blank database into complete trusted market history. Reader access and the
existing verified snapshot provisioning path must be validated before a real-data
launch. No new market Writer was developed or run. Worker Writer/sync/export
shortcuts and scheduled/background jobs are disabled in this candidate.

## Local end-to-end evidence

One fresh synthetic SQLite ledger runs the real registration/member/stock POST/
intraday/Admin handlers: register with five credits, search the existing catalogue,
analyze a seeded validated-shape synthetic stock, charge once, repeat the same
stock/date without charging twice, fetch one mocked protected 60m Reader response,
calculate finite MA60 with the existing engine, read the cache without another
request, provision an independently authenticated Admin UUID, test concurrent
last-credit accounting and logout. These are real local handlers and transactions,
not a second quota implementation and not production market acceptance.

Additional tests cover anonymous/forged/expired sessions, ordinary-member Admin
denial, invalid modes, absent DB, disabled data access, unchanged schema, exact new
Reader-client signing, existing CDP summary and heatmap logic. All HTTP in tests
is intercepted; official services and production DBs are never used.

Final selected suite: **55/55 passed**; final production build and offline
artifact preflight passed. Full Typecheck remains **145 baseline diagnostics**,
with zero newly added normalized diagnostics. No live market or hosted membership
test was run. A duplicate type import was corrected before the final rerun.

```sh
node --test tests/locked-v2-release-candidate.test.mjs tests/locked-fail-closed.test.mjs tests/premium-admin.test.mjs tests/locked-existing-source.test.mjs tests/cdp-hour-summary.test.mjs tests/market-heatmap.test.mjs
npm run build
node candidate/preflight.mjs
node candidate/package.mjs /absolute/private/output
```

## Actual hosted status and shortest next step

Probe remains private v3, with no database binding/tables and no automations.
No Site save/deploy, settings update, database provisioning, SQL execution or
production endpoint call was performed. No V1 permission investigation was run.

The only storage-deployment blocker is still a supported, verifiable association
between Probe and a freshly isolated D1. Current tools expose binding/table names,
not that resource identity or a separately verifiable provisioning operation.
Accordingly the candidate is **not deployed** and is not represented as a working
real-member/real-market website. A different binding name or placeholder local
UUID is not isolation proof.

After that association is proven, review/apply the separate unchanged schema only
to the new DB, configure locked mode, and independently register the V2 test member
and UUID Admin. Then authorize the exact new Reader client with newly issued,
least-privilege credentials and validate real snapshot data. Finally enable the
data flag and perform the authorized private integration deployment and hosted
member/data acceptance. Do not copy V1 accounts or secrets or restart schedules.

## Packages

The application tarball contains full compiled Worker/client code and logical
`DB` binding intent, with **zero automatic migrations**. Its target is Probe,
never V1. The separate ZIP is static migration source, including existing public
ETF reference seeds, not a database export and not member data. The package
manifest records SHA-256 and `deploymentReady:false`. Do not upload it to Sites
until isolation and deployment authorization gates are met.
