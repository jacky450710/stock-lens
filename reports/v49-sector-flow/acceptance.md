# Source v82 / Locked v49 — sector flow upgrade

## Implemented scope

- Removed sectorCandidates' fewer-than-five theme/industry expansion. The legacy entry and new bubble/detail model share explicit membership for curated baskets. 2308 is in the 11-member power basket; 2382/2356/2345 are not. No fake classifications or zero institutional rows are created.
- Added 13 Owner-curated research baskets covering the requested power, cooling, liquid cooling, servers, foundry, CCL, PCB/substrates, networking/optics, memory, ASIC/IP, packaging/test, petrochemical and biotech names. These are research baskets, not a replacement for official primary industry classification. Thermal/liquid-cooling and memory/packaging overlap intentionally; cross-basket sums are not market totals. CCL retains the four specifically requested manufacturers rather than adding unrelated PCB/copper-foil firms to reach six. 3290 remains an explicitly labelled Owner-requested extension, not a verified power-main-business classification. Uncurated legacy fine sectors remain exact-member groups; they are not padded to six.
- Bubble counts/breadth use defined members including zero-activity members, not only nonzero/observed rows. Missing members/dates are kept distinct. No unrelated stocks enter a selected sector.
- Focus shows at most four largest absolute estimates per quadrant; all mode retains every eligible sector. Quadrant summary supports filtering and counts contrarian buying. Pixel collision stays within signed quadrants with deterministic grid fallback. The mobile chart scrolls horizontally in a bounded 800px canvas so circles and labels have room. Separation changes within-quadrant display position; exact strength/acceleration remain in the list. Missing ten-day acceleration history is not fabricated into a quadrant.
- Replaced Top5 panel with independent1/5/20-day cards, leader/other contribution bars, 20 available-session signed daily bars, selected-period shading, and every basket member with net-amount/return sorting, relative bars and original onPick navigation. Estimates use actual institutional net shares times the latest available closing price as of the selected date; volume is not used to invent institutional flow. Historical replay cannot use future prices. Missing data is an em dash or labelled subtotal; even the other-members subtotal is null if none are observed. Relative contribution uses sums of absolute member net amounts, not fabricated gross buying/selling totals.

## Data evidence

`retained-fixture.json` replays the existing hash-verified2026-10-21 TWSE MI_INDEX and T86 payloads. Power has7/11 priced institutional members in this TWSE-only fixture. 2308 closes1625, official total net shares−2,335,966, giving−37.9594475億 at that closing price. The other four members are not silently filled. The payload hashes match the existing official fixture manifest. This is retained data, not current live website evidence.

Synthetic fixtures separately verify full11-member1/5/20-day arithmetic, genuine zero vs missing rows, future-date exclusion, conflicting duplicates, complete/partial coverage, exact leader shares, density selection and non-overlap. SSR verifies markup/data contracts only, not browser behavior or iPhone appearance.

## Commands and results

| Check | Result |
|---|---|
| `node --test tests/fund-sector-v82.test.mjs tests/live-ui.test.mjs tests/sector-snapshot.test.mjs` |47/47 PASS |
| Locked new `node --test tests/fund-sector-v82.test.mjs` |10/10 PASS |
| Source affected existing core (`source-core-command.sh`) |263/263 PASS |
| Locked membership/HMAC/quota/Reader/period/UI regression |55/55 PASS |
| `npm run build` in both checkouts |PASS / PASS |
| `npx --no-install tsc --noEmit --pretty false --incremental false` |127 Source /137 Locked, zero new diagnostic identities |
| Changed-file ESLint with identical dependencies vs e9fde94 / a90ebed |20→14 existing errors per checkout; zero new errors or warnings |
| `git diff --check`; shared module/CSS hashes |PASS |

Extended command adds `tests/product-ui.test.mjs tests/classification-regression.test.mjs`:69 tests,65 PASS,4 FAIL. The baseline on e9fde94 has59 tests,53 PASS,6 FAIL. Two related fixture contracts were repaired: the five-member fixture now explicitly supplies five high-confidence synthetic classifications; the star-map Reader fixture is seeded directly into isolated SQLite and asserts readback makes no mutations, rather than trying to invoke a forbidden production Writer. No protection is relaxed.

Remaining pre-existing failures are not reported as PASS:

1. `classification-regression`: MOPS codes after20 — existing Low vs expected Medium.
2. `classification-regression`: unique business phrase — existing Low vs expected Medium.
3. `product-ui`: old three-plus-two daily-grid source-string contract.
4. `product-ui`: old overview/fundamentals/news source-order contract.

Raw test names/counts and normalized static-check comparison are in this folder. The full repository is not all-green.

## Protection and publication

Changes are limited to flow UI/model/membership, the old candidate helper, tests and evidence. No Provider/HTTP strategy, D1 SQL/schema, DB binding, Reader protocol/HMAC, membership/quota, Secret/environment, persistence core, Writer/Automation or chart-gesture changes. Source/Locked share identical implementation hashes. Archive migration arrays remain empty; this is not proof of platform pending-migration or backup status. No formal D1 operation was issued.

Both native deployments are authorized by the Owner. Saved versions/deployed commits and IDs will be recorded in a separate receipt. Real iPhone/Safari interaction, current full20-session constituent coverage, and real user clicks/sorting are PENDING unless independently evidenced. This session has no supported browser executor, and outbound chatgpt.site access is restricted; no SSR or synthetic fixture is presented as formal website acceptance.
