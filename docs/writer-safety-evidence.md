# Premium Writer safety evidence

This record does not authorize production writes, restores, backfills or scheduling.

## Production database identity and recovery

The Source Site is `appgprj_6ac7d3e5dd448191a733e606cae4b7b2`, binding `DB`.
Sites' current database inspection tools expose bindings/tables, not the physical
Cloudflare database UUID, PITR retention, recovery bookmarks or restore history.
`vite.config.ts` contains a local placeholder UUID, NOT the production UUID.
Do not assume Cloudflare PITR is enabled merely because the binding is D1.

Minimum operator evidence, from the hosting/database administrator:

1. The Source Site → `DB` → actual database UUID mapping.
2. An existing backup/recovery point ID, capture time, usable retention window
   and confirmation it covers the relevant production state.
3. A prior isolated restore/recovery rehearsal receipt, or an approved isolated
   unpublished-batch rollback receipt. Never restore production for this check.

The existing server-only `PREMIUM_WRITER_SMOKE_BACKUP` gate expects this JSON:

```json
{
  "projectId": "appgprj_6ac7d3e5dd448191a733e606cae4b7b2",
  "backupId": "<real verified backup/recovery reference, at least 8 characters>",
  "createdAt": "<ISO timestamp, not future and no older than 24 hours>",
  "expiresAt": "<future ISO timestamp, no more than 24 hours after createdAt>",
  "approved": true,
  "rollback": "isolated-unpublished-only"
}
```

This document is an attestation gate, not proof that a backup exists. Never use
fixture references or set approval merely to enable the button. A successful
five-record staging/readback/cleanup does not prove snapshot publication or
Locked replication. These require separate subsequent authorization/checks.

## TPEx redirects

Current routes (GET, JSON requested; no Cookie/session acquisition):

- Quotes: `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes`, date YYYY/MM/DD, response=json.
- Institutions: `https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade`, date YYYY/MM/DD, type=Daily, response=json.

Production checkpoints record `OFFICIAL_PRICE_HTTP_302` and
`TPEx_HISTORY_HTTP_302`. An older coverage checkpoint recorded a loop to
`https://www.tpex.org.tw/errors`; that is an error destination, not a verified
replacement data endpoint. The retained failures do not contain Location or
content-type, so neither exact current redirect target nor anti-bot/session
causation has been established. Executor policy currently excludes TPEx.

Quotes already allow at most one same-origin redirect. Institutions request a
manual redirect. Do not change either route or introduce cookies/challenges
without a captured official response establishing the correct contract.

## Row-count rejection

`derived:market` failed at `derive:summary:prepare` with
`WRITER_ROW_COUNT_INVALID`. The old checkpoint did not preserve the input count.
The existing rule accepts a rows/stocks array containing 1–3000 entries; it is
not an assertion that every dataset must contain exactly 3000 stocks. Missing
array, empty array and exceeding the cap previously shared an indistinguishable
error code. The patch preserves that code and all validation requirements while
recording the field, received count (null if no array), declared count if present,
allowed range, date and reason in logs and the normal failure checkpoint. It logs
no rows or credentials and does not restart blocked work. Date mismatches remain
separate failures. A local reproduction is not the historical production count.
