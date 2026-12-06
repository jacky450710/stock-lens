# Pages Gateway / Reader key repair

## Verified implementation

The deployed Supabase v5 verifier reads `LOCKED_V2_GATEWAY_SECRET`, not the
Reader secret. Original Sites uses the same Gateway URL and logical site ID.
Working legacy requests therefore depend on that existing key. Secret values
cannot be recovered through the available management tools; do not replace it.

The additive verifier retains the exact legacy canonical message and all member
RPC, tenant, session, password, role, quota, nonce and history logic. Pages sends
`X-Stock-Lens-Gateway-Key: pages-v1` and signs
`pages-v1\n{site}\n{time}\n{nonce}\n{body}` with a separate key. Unknown key IDs,
cross-key signatures, expired signatures and replays are rejected. Missing Pages
configuration never falls back to the legacy key. No database migration is used.

## Owner-only secret setup (never put values in chat or Git)

Generate one new random key (at least 32 random bytes; 64 hexadecimal characters
is suitable) in your password manager and save it securely. Set the SAME new
value in these two places:

1. Supabase Dashboard → project `hjlsuzqnomxfqpskposg` → Edge Functions → Secrets:
   **add `LOCKED_V2_GATEWAY_PAGES_SECRET`**. Leave existing
   `LOCKED_V2_GATEWAY_SECRET`, service-role and admin settings unchanged.
2. Cloudflare Dashboard → Workers & Pages → `stock-lens-locked-jacky` → Settings
   → Variables and Secrets → Production → Add → Secret:
   **`LOCKED_V2_GATEWAY_SECRET`**. This is the NEW Pages key, not the old Sites key.

In the same Locked Pages Production secrets section, set the recovered
**`LOCKED_V2_READER_SECRET`**, which must match Source Pages
`MARKET_READER_V2_SECRET`. The recovered Reader secret is not the Gateway key.
Save and redeploy Locked to apply Cloudflare runtime-secret changes. Supabase
secrets become available without editing code. The engineer can trigger the
existing deployment workflow after the Owner confirms setup; no ZIP/Docker task.

`LOCKED_V2_READER_DISPATCH_TOKEN` is not required for Pages. Do not replace it
with an R2 key, deployment token or dummy value. The Source application validates
request HMAC, client identity, URL, time and nonce, and returns a signed response.
`OAI-Sites-Authorization` was an outer Sites-platform transport header; the Source
app does not validate it. The new transport omits it ONLY for the exact pinned
Source Pages origin. The old Sites transport still requires its token.

## Deployment and acceptance

Deploy the additive Supabase verifier before the Pages client. Keep
`verify_jwt=false` as on v5: this function authenticates its own HMAC before RPC.
If verifier deployment fails, do not claim the Pages Gateway is ready. Existing
legacy verification must remain enabled indefinitely until separately retired.

Run from `web/locked`:

```
node --test ../../cloudflare-pages/security-fixtures/*.test.mjs
```

The 28 isolated tests exercise the actual member adapter, Gateway and PostgreSQL
RPC in PGlite, both market Readers, 121 synthetic-format shards, 1955 stocks, 65
sectors and 914 partial evidence. They do not log in to a real member account or
charge real quota. Source runtime has another 10 readonly regression tests.

The existing GitHub Actions workflow also checks the deployed Source root,
assets, R2, Locked homepage, anonymous rejection and public Gateway signature
refusal. These checks are NOT authenticated acceptance. After secret setup, the
Owner logs in at Locked using the existing account. Verify member identity, role,
remaining quota and a 914 institutional view; repeat the same stock/date and
confirm it does not charge twice. No signup, role change, quota reset or database
replacement is part of this repair. Until this real flow passes, report member
login/quota/914 as pending, never as accepted.

Original ChatGPT Sites, NAS, Cloud Sync and R2 historical objects are untouched.

Rerunning the Locked readiness job refreshes the Locked deployment to load current runtime Secrets. The public acceptance report also checks Production Reader-secret presence; presence alone is not proof of matching HMAC keys or authenticated Reader success.

The Locked Pages Worker explicitly serves its hashed JS/CSS through ASSETS. Public acceptance now opens a fresh anonymous Chrome browser and requires the real login form after the member API returns 401; SSR HTTP 200 alone is insufficient. This browser test never supplies credentials or creates a member.
