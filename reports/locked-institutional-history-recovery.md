# Locked institutional-history recovery candidate

Base: PR67 e6da16c7faa2554da91028c95089d55df938dbf8.
Source counterpart: fix/institutional-history-recovery, commit bfffba0352f5d8da9ece16cfd63ae43104e1815d; full evidence/commands in Source reports/institutional-history-recovery.md and institutional-history-recovery-validation.json.

Only shared history client, institutional periods, daily-net ratio observation, decision-model period output, card rendering and period tests are changed. No Source upstream Provider is added to Locked. No member, mail/Postgres auth, HMAC, quota, schema, hosting, secret or database changes.

Continuation retains successes after a recoverable timeout and requests missing dates within20pages;429 stops immediately. Calendar/identity/duplicate conflicts fail closed. Complete60/20/10/5/3 periods share exact rows. 914 ratios are explicit daily-net-share observations, never gross actual purchases/sales, and do not emit a>=2verdict for incomplete periods or zero denominators.

Validation: `node --test tests/institutional-periods.test.mjs`6/6. `npm run build`PASS. Source's full198/198 suite loads this actual Locked client against the same retained60T86date set and checks byte parity of shared client/period/ratio/card code. No Safari or formal Sites Runtime proof. Original5period expectations repaired with correct total/calendar fixtures and current completeness semantics; no protection relaxed.

No deployment/merge, no production mutation. Formal Locked remainsv32 (Sourcev61/Revision23). Source formal D1 backup/restore and pending migrations remain unverified and block deployment. CODE_VERIFIED / OFFLINE_TESTED only; SITES_RUNTIME_VERIFIED=false, PRODUCTION_VERIFIED=false, BLOCKED_PRODUCTION_SAFETY.

Rollback by reverting this candidate commit; no database/config rollback needed because none changed.
