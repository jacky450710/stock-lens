# Integrated technical observations — v51/v25 baseline

Architecture remains official HTTP → Sites backend → shared Reader. No migrations, D1 writes, new database, Secret changes, Writer/Cron enablement or access-policy change.

## Production TPEx evidence

Source production logs at 2026-10-23 show GET requests to the official host www.tpex.org.tw for /openapi/v1/tpex_mainboard_quotes, /openapi/v1/tpex_mainboard_daily_close_quotes, and /openapi/v1/tpex_3insti_daily_trading returning HTTP302 with same-origin Location /errors, followed=false. These are upstream responses, not a Sites product-route HTTP404. No reason such as WAF, blocked IP or wrong subscription can be inferred from the redirect alone. No new guessed fallback URL was added.

The official TPEx information purchase page documents a supported subscription/download or specific-URL integration, subject to terms and pricing: https://www.tpex.org.tw/zh-tw/service/data/product/post.html . No subscription, purchase, credential or Source permission was changed. 6173/6274/3105/3131 remain unaccepted until a genuine official response passes validation.

## Implemented

- Fugle shared historical candles normalizer/request accepts explicit 15 or 60 minutes. Strict symbol/exchange, start timestamps, Taiwan regular session, completed-bar and lot-to-share validation. Existing 60-minute wrapper, rate budget, cooldown, memory-only publication and protected runtime Secret remain.
- Source/Locked timeframe option is part of the signed URL and cache identity. A requested 15-minute result cannot be satisfied by 60-minute data. CDP 60-minute logic explicitly rejects a 15-minute input. No day-to-minute synthesis.
- Technical chart offers 15/60/day/week/month with shared MA5/10/20/60, volume, KD and MACD. Decision observation can request the same 15-minute source while existing F1 reads 60-minute data. An API Secret existing does not prove its plan entitlement.
- Daily gap model tracks up/down, remaining range, partial/full fill and current-price-relative position. Raw gaps require verified adjacent official sessions, independent prior-close reference through the remaining raw chain, and no known corporate action across the interval. Adjusted gaps require validated common corporate-action revision/factors. Unverified candidates are not drawn or used as support/resistance.
- Chart uses clipped horizontal gray zones in the existing zoom/pan coordinate system. Support is translucent, resistance darker; filled zones hidden by default. Same stock-resolved data feeds integrated trend, price levels, volume comparison, 5/10/20 institutional sums and exact buy-day ratios. Missing sessions cannot become full-period conclusions.
- New compact decision cards distinguish facts, model observations, missing evidence and risks. A 20-session mini chart leaves missing dates empty. No undocumented eight-stage/914 strategy rules were invented; existing research/period models remain available.

## Source contracts and limits

Official Fugle Historical Candles docs: https://developer.fugle.tw/docs/data/http-api/historical/candles/ . Supports timeframe=15; regular equity minute volume is lots, converted to shares. Historical bars are updated after market by 16:30, with minute history documented from 2023-05-23. Rate limits and fees depend on the key's plan; no fee assumption or purchase was made. API401/403/429/timeout retains the last trusted data or rejects with a stable error code without retrying.

## Verification boundaries

New contract/gap tests use explicit synthetic boundary fixtures; institutional sums/ratios use previously captured dated official T86 payloads. Neither is formal Site acceptance. Both production builds and incremental typecheck must be verified before publication. Four legacy Fugle tests expect D1 writes through the old non-deployed route and fail under the unchanged Source write guard; they are not evidence of a new published-reader failure. A stale redirect:error assertion was corrected to workerd-compatible redirect:manual.

Private Sites HTTP is blocked from this executor by its destination policy (CONNECT403), distinct from TPEx's official HTTP302. Formal stock/15-minute/phone acceptance must be recorded from actual Site logs and owner browser; no claim of those successes is made without evidence.
