# Premium V2.6 heatmap

Both Premium Sites use the same selection, classification, Canvas and readonly
data adapters. Original V2 Sites, Writer jobs, scheduling and member entitlements
are unchanged. No new schema, backfill or publication runs during a heatmap GET.

## Population and dates

Published official daily snapshots and already-validated trusted-record storage
form the mother universe. Existing publication/price validators still apply.
Missing turnover, invalid prices or unavailable previous-close changes are not
zero-filled. Market/source/date mismatches are excluded. A failed source retains
valid stored data. Latest dates are independent for TWSE and TPEx; mixed/partial
markets are explicitly identified rather than labeled a same-day complete market.

Selection is: complete available universe → market + industry → optional sector
focus → turnover order → 50/100/200/all. Symbol identities are unique throughout.
Top100 and both markets are defaults; preferences use a versioned localStorage
object, with validation and no index-based IDs. Switching never refetches quotes.

## Taxonomy

Use the existing official/primary/secondary/theme taxonomy. Official company
profile caches, when present, are read with their true issuer/market identities.
OpenAPI TWSE provenance is recognized. Explicit, sourced business descriptions
can contribute secondary classifications and explicit AI-server/silicon-photonics
themes. Ambiguous multi-business text does not invent a primary business. No
company is added from its name, unsourced old tags, search snippets or AI text.

The checked-in registry alone verifies thermal 8, PCB 2, CCL 1 and AI server 6.
These are baseline classification counts, NOT production quote coverage counts.
The API returns `taxonomyCounts` after including actual official cached business
evidence and validated market availability. Never describe baseline counts as
live production counts. Each sector header total/count covers its actual tiles.

## Read sharing and rendering

Locked reads the same Source through the existing protected server dispatch and
HMAC mechanism, with a GET-only domain-specific signature and response validation.
No credential is sent to the browser. If this read fails, Locked explicitly marks
its local trusted fallback. Cache keys include source versions and effective
dates; concurrent reads coalesce. Static classifications are not redundantly
serialized when their verified relations have not changed.

Every selected stock keeps turnover-proportional area; the old implicit 32/65
limits, turnover cutoffs and iterative small-tile deletion are removed. One Canvas
draws dense views. Small tiles hide secondary text. Tap opens full identity,
turnover/change/date and the original stock-analysis entry. Accessible searchable
rows render on demand, 50 at a time, without dropping the underlying all-mode
population. Sector focus starts from the full eligible universe again.

## Focused verification

- `node --test tests/premium-v26.test.mjs tests/market-heatmap.test.mjs`
- Source: `node --test tests/premium-v26-reader.test.mjs`
- Locked: `node --test tests/premium-v26-locked.test.mjs`
- `node tests/premium-v26-mobile.cjs` (Chromium/Playwright environment)

The browser test uses explicitly labeled synthetic turnover weights with actual
catalog names. It compares the pinned v11 UI and new UI, checks 390/430 + light/
dark, population, out-of-Top100 industry filtering, date warnings, focus, tap,
stock navigation, storage and request count. Its first-render/switch P50/P95
measure local rendering, not real production/network/D1 latency. No production
Writer POST, schedule activation or fabricated financial snapshot is performed.
