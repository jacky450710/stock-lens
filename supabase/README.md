# Stock Lens Supabase staging

This migration creates Supabase Auth-linked member profiles, five-use trials,
same-stock/same-date deduplication, subscriptions, suspension, and audited admin
adjustments. RLS permits members to read only their own profile and usage. The
`consume_analysis` and `admin_adjust_member` RPCs keep credit and membership
changes server controlled and idempotent.

After a Supabase project is connected:

1. Apply the migration.
2. Configure Email OTP or Magic Link and the production redirect origin.
3. Promote Jacky's verified user row to `role = 'admin'`.
4. Supply the project URL and publishable key to the independent frontend.
5. Keep the service-role key server-side only.

The existing D1 database currently contains zero member rows, so there is no
member backfill to run. Live stock quotes and news remain request-time data and
are not copied into Supabase.
