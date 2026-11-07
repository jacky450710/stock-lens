# Source v83 / Locked v50

## Concrete fixes

- Replaced the800px/760px scrolling canvas with a measured-width,420px mobile four-quadrant canvas. ResizeObserver responds to its actual container. Focus keeps the four largest absolute flow amounts per quadrant. All mode pages four per quadrant in the same fixed canvas. Deterministic within-quadrant two-by-two placement keeps48–84px circles inside their signed quadrants at mobile widths; corners and central0 remain visible. Display separation is schematic; exact strength remains in the list.
- Period cards1/5/20 use one selected model for leader, other contribution, member amounts and highlighted daily bars. Clicking a bar selects that actual single day, updates the list/contributions and labels its date; period-card selection resets to the latest period. Buy sorts signed amount descending, sell ascending, return descending, unknowns last. The leading contributor now follows the sector net direction instead of blindly choosing absolute value. Institutional amounts remain actual signed shares times the as-of closing price, not invented from volume.
- Removed the registry-membership exclusion that was silently suppressing curated stocks from their original exact fine groups. Fine-group membership now starts from the complete existing classification snapshot rather than just today's successfully returned records, preserving missing members in coverage denominators.
- Removed3290 from the power group (the prior implementation explicitly admitted it was not power main business). Added18 exact research baskets for equipment, facility engineering, optics, networks, batteries, automation, electrical equipment, container/bulk shipping, banks, auto electronics, panels, passive components, connectors, chassis, steel, food and slide rails. Research baskets are explicitly labelled; no claim that all members are pure-play AI/CPO/BBU companies. Do not combine research-basket sums as a market total. Container shipping3 and slide rails2 are retained without unrelated padding. The31 curated baskets share identical research-filter membership in the heatmap and fund-flow views.

## Full classification inventory and limits

classification-audit.json/.md enumerate every126 exposed official/fine/theme/research filter and65 bubble definitions across2143 symbols, including all member IDs, source references where retained, counts and sparse groups. This is an exhaustive local inventory, NOT a fresh verification of2143 companies' businesses.2101 existing snapshot entries lack verified detailed-business status;61 filters have fewer than4 members. Existing official/fine/theme classifications have not been guessed or mass-promoted. CoWoS and other sparse theme evidence remains incomplete. New research baskets are curated candidates, not new official corporate evidence. Therefore the request for100% accurate full-market business classification remains PARTIAL and needs dated issuer disclosures. No data source or validation rule is weakened.

## Commands and actual results

- `node --test tests/fund-sector-v82.test.mjs tests/live-ui.test.mjs tests/sector-snapshot.test.mjs`:62/62. Includes geometry at280,320,343,375,390,430,800px, all-page completeness, signed sort, selected-day model, shared research filters, true zero vs missing, date conflicts, coverage and retained official fixture. Synthetic tests and SSR are offline contracts, not mobile browser tests.
- `bash reports/v82-sector-flow/source-core-command.sh`:263/263 (unchanged Source/Reader/HMAC/market regression).
- Locked existing membership/HMAC/quota/Reader/period/mobile suite plus `tests/fund-sector-v82.test.mjs`:80/80 (55 existing +25 current).
- `node --test tests/product-ui.test.mjs tests/classification-regression.test.mjs`:18/22, same4 failures as v82: two Low/Medium profile trust expectations, old three-plus-two daily grid assertion, old overview/news source-order assertion. These are NOT labelled PASS.
- `npm run build`: Source and Locked PASS. Existing large-chunk and route-analysis notices remain.
- `npx --no-install tsc --noEmit --pretty false --incremental false`: Source127 / Locked137 existing errors, zero new normalized diagnostic identities vs each checkout's starting HEAD.
- Same installed ESLint/config on changed executable files:12 existing errors before and after, no new diagnostic identities.
- `git diff --check`: PASS. All8 shared implementation/test files match hashes.

## Production protection / verification

No Provider, price/reference validation, chart gesture, Reader/HMAC contract, membership/quota, SQL/schema/migration, binding, environment, Secret, Writer or Automation changes. Source build retains DB binding; Locked none. Both archive migration arrays are empty. This does not assert pending platform migrations or prove D1 recovery. No D1 operation was issued.

Native site metadata before publication: Source82 / Locked49, authenticated owner, each one allowed user, no groups or external visitors. Source Automation remains disabled. Current environment has no remote-desktop/browser capability or callable CUA/browser executor. Real iPhone/Safari rendering and current member-data click-through remain PENDING; no screenshots/SSR are presented as phone acceptance. Native deployment status and exact SHA/version receipts will be recorded separately.
