# Locked stock analysis continuity — 2026-10-22

Use the exact same shared date/analysis adapter, resolver, seven-aspect presenter and stock cache as Source. Only the signed Source BFF and existing Supabase membership/quota controls differ.

Summary is independently readable through the authenticated Source resource. Primary retained analysis marked non-chargeable is rendered without finish_analysis; can_read and all membership/Origin/HMAC guards remain in effect. A signed request contract prevents old clients from accidentally charging new partial primary results during Source-first deployment. No Source credentials are exposed or added to Locked.

Acceptance: 9/9 current Reader + PostgreSQL integration tests pass, including real isolated PostgreSQL verification of five credits remaining and zero analysis rows after a retained Source failure. Anonymous requests, incorrect MACs, invalid data and same-day deduplication remain covered. Source's separate official replay tests cover four symbols and all shared analysis logic. Runtime/browser acceptance is separate and must not be inferred from build.

No member schema, Session, Secret, configuration, quota rule, formal market write or schedule activation. Re-read text no longer claims it started a Writer, and the forbidden background data-refresh call has been removed.
