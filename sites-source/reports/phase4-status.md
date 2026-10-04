# Phase 4 review

Baseline V33, checkpoint-phase4-v33.

## Findings
- Existing exact-symbol engine already fixed the historic MOPS code shift. No present array-index joins found in inspected classification/heatmap routes.
- TWSE company basics endpoint lacks business descriptions; TPEx retrieval returned 502 in this environment. Added dated minimal TWSE industry evidence for broad-only fallback, no inferred fine sectors.
- Legacy registry entries without evidence URL now Medium and fine sector pending. Company text unique rule only grants Medium theme; Low returns other/pending. Five reported cases have official source links.
- Cached old classifications, missing heatmap tags, and repeated linear row lookup fixed; old validated market numbers reused with newly computed classification. Cache version 2026-09-13-v3.
- AI tags no longer force electrical components, networking or server makers into an AI primary sector.

## Heatmap
Measured size gates: mobile area >=3000px², width>=60px, height>=50px; turnover >=350 million TWD and >=0.18% selected universe. Up to32 mobile candidates then readable layout filtering; no minimum size inflation. All hidden stocks preserved in market/sector totals. Nested group headers take fixed16% area so stock layout areas remain proportional across sectors.
390px container browser: 18 visible tiles, no text overflow; category change288ms. Browser connection timed out on stock click, so end-to-end pick is UNVERIFIED; callback wiring unchanged. This is narrow-container testing, not an actual iPhone device. Temporary QA route with true captured snapshot was removed before build.

## Tests and limitations
34 targeted data/layout tests PASS, including six industries × five stocks, reported five cases and prior daily/indicator/adjustment-error tests. Additional stale main membership test failed because lib/membership.ts is absent in main checkout. Typecheck retains baseline Cloudflare and nullable live-price errors. Build PASS.
Trial membership unit test also blocked by missing esbuild dependency in the recovered trial checkout; no Trial source or dependencies changed. Phase2 live Auth/quota UNVERIFIED. Phase3 live adjusted data remains blocked from prior phase. No claim of all-phase PASS. Full revenue/product re-verification of all1839 companies UNVERIFIED.

Universe 1839; High 31; Medium 948; Low 860. Previously High112/Low1727. Broad coverage improvement does not imply fine-sector verification. Full audit in phase4-classification-audit.json.
