# Native Runtime evidence and heatmap follow-up

2026-11-04T08:47:52.630Z Source v67 script cc55214c-63c4-4b60-930f-3b1b76ba072a request 0f0d4f3f25a60773bd5338bc189d0ee2 logged personal_finmind_http: TaiwanStockPrice / 6173, HTTP200, API200,101 validated rows,2026-05-28..2026-11-04,persisted=false. Native Sites logs, not Codex HTTP. TPEx official paths still302/errors. TWSE price1255 records and T86 1082 records for2026-11-04 also logged successfully.

The heatmap request was canceled at6008ms, so this is provider data acquisition evidence, not a completed heatmap response or mobile visual acceptance. Code review found missing-market selection happened before personal fallback, causing redundant legacy snapshot reconstruction after a valid replacement. Move selection after fallback and add isolated signed-reader assertion of zero legacy snapshot reads. Add bounded normalized subset-ready audit. Follow-up15/15 tests and Production Build pass; TypeScript127 existing/zero added. Publish this small follow-up as the next actual Source version (v68); Locked v37 code need not change. Native receipt will record actual status separately.

No claim of full OTC market coverage, actual institutional range success, hosted member validation, or complete60-day periods. Those require their own real requests and evidence.
