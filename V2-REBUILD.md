# Stock Lens V2

Base GitHub commit: a61b5dd7f5ff87b1a614068018e8ea1932c7273d.
The tracked source checkpoint at checkpoints/stock-lens-sites-v46-source.tar.gz was extracted into a new clone. Its recorded Site source is ebaac4dbe5c511af876230cdd4e7b8133b601f27; V2 does not claim that historical Site commit or b0b176d614790c12f26bfb00457525ff6ead7180 as its version.

Both new deployments use this one market/stock code tree. STOCK_LENS_MODE controls only the independent server-side membership gate; there is no iframe dependency on a legacy Site. Legacy Site identities and databases are never used for deployment.

## New databases

Only drizzle-v2 schema migrations are packaged for new Sites. Earlier drizzle migrations and the original checkpoint remain historical source; their market snapshot seed/backfill data is not applied to V2. The V2 baseline creates adjusted_price_history (symbol + trade_date primary key), valuation_snapshots, monthly_revenue_history, company_profiles, snapshot storage, and email membership/session/verification tables. No production database has been migrated yet.

D1 snapshots render first. The stock screen automatically calls detailRefresh in the background and updates independently settled datasets. Corporate-event refresh reads dividend reference prices, capital reduction references, and split/par-value events, not an adjusted-price API. It persists adjusted daily OHLC, revision, factors, raw volume and metadata. Week/month charts and all technical calculations consume the same daily series. Incomplete corporate event coverage stays explicitly unavailable/building, or retains an existing series as stale.

Valuation source order is official TWSE/TPEx then FinMind, retaining each last valid metric with its own date. Revenue merges official latest MOPS reporting with provider historical MOPS revenue, retaining up to 36 months and calculating calendar YoY/MoM. Availability of 24 months is checked, not fabricated. Company names and business descriptions are normalized from official profiles.

Email/password registration and login use salted PBKDF2 password hashes and HttpOnly, Secure, SameSite session cookies. Trials are charged atomically on successful stock/date analyses, duplicates remain free, and paid/suspended/revoked states are checked server-side. A configured admin email only gains administrator access after email verification. RESEND_API_KEY, AUTH_EMAIL_FROM and MEMBERSHIP_ADMIN_EMAIL are needed for real administrator enrollment. No administrator is automatically selected or self-verified.

## Z / Score

Population: one stock and investor category, previous 20 finite institutional observations excluding the current observation. Mean = sum(history)/20. Population standard deviation = sqrt(sum((x-mean)^2)/20). Current value is the current net share amount. Z = (current - mean)/standard deviation. Missing or zero-variance history produces no Z value.

Score retains existing weights: Z 35%, participation 25%, five-day continuity 20%, acceleration 10%, liquidity 10%; the weighted score is multiplied by the liquidity confirmation / 100, clamped to 0–100. Display text describes distance from the recent mean and labels score as anomaly intensity, not probability.

## Focused checks

node tests/v2-data.test.mjs
node tests/v2-membership.test.mjs
node tests/v2-refresh.test.mjs
node tests/timeframes.test.mjs
npm run build

These comprise 36 focused assertions before runtime acceptance. The local compiled production Worker also passes anonymous rejection, email signup (five trials), profile/session, non-admin denial, logout/revocation and login smoke checks; see reports/v2-local-smoke.json. Production source/provider acceptance must additionally verify 2330, 2317, 2409, 0050, 6488 and a stock with a recent corporate action. Synthetic values in unit tests are not application data. ETFs do not have corporate PE/PB or monthly operating revenue; unavailable fields must never be fabricated.

## Current runtime prerequisites

The managed executor HTTP allowlist currently excludes openapi.twse.com.tw, www.tpex.org.tw, api.finmindtrade.com, query1.finance.yahoo.com, api.resend.com and any new Site domain. Source access succeeds through the configured GitHub identity, but provider and deployed runtime acceptance cannot be claimed under that allowlist. Sites connector deployment tools are exposed; local bundled site-workflow helpers are unavailable in this executor. Native source/version/deploy calls must be used only with exact pushed source and verified Worker archives.
