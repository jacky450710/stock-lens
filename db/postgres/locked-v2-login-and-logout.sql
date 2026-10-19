-- Applied to NEW project hjlsuzqnomxfqpskposg ONLY.
-- Migration: locked_v2_login_and_logout_functions.
CREATE OR REPLACE FUNCTION locked_v2.login_identity(p_email text)
RETURNS TABLE(member_id text,password_hash text,salt text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,locked_v2 AS $$
 SELECT a.id,a.password_hash,a.salt FROM locked_v2.email_accounts a
 JOIN locked_v2.members m ON m.id=a.id
 WHERE a.email=lower(trim(p_email)) AND m.suspended=0 LIMIT 1
$$;
CREATE OR REPLACE FUNCTION locked_v2.revoke_session(p_token_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,locked_v2 AS $$
BEGIN
 DELETE FROM locked_v2.email_sessions WHERE token_hash=p_token_hash;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION locked_v2.login_identity(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION locked_v2.revoke_session(text) FROM PUBLIC,anon,authenticated,service_role;
-- Password hash must never be returned to browsers or untrusted callers.
-- These functions are deliberately unreachable from public REST roles.
