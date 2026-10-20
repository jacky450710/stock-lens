-- Applied ONLY to Supabase new project hjlsuzqnomxfqpskposg.
-- Migration name: locked_v2_gateway_replay_nonce
CREATE TABLE locked_v2.gateway_nonces (
 site_id text NOT NULL, nonce text NOT NULL, received_at bigint NOT NULL,
 expires_at bigint NOT NULL, PRIMARY KEY(site_id,nonce)
);
REVOKE ALL ON locked_v2.gateway_nonces FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX gateway_nonces_expiry_idx ON locked_v2.gateway_nonces(expires_at);
CREATE OR REPLACE FUNCTION locked_v2.claim_gateway_nonce(
 p_site_id text,p_nonce text,p_now_ms bigint
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,locked_v2 AS $$
BEGIN
 IF p_site_id IS NULL OR p_site_id='' OR p_nonce IS NULL OR p_nonce='' OR p_now_ms<=0 THEN RETURN false; END IF;
 INSERT INTO locked_v2.gateway_nonces(site_id,nonce,received_at,expires_at)
 VALUES(p_site_id,p_nonce,p_now_ms,p_now_ms+120000)
 ON CONFLICT DO NOTHING;
 RETURN FOUND;
END; $$;
REVOKE ALL ON FUNCTION locked_v2.claim_gateway_nonce(text,text,bigint)
 FROM PUBLIC,anon,authenticated,service_role;
-- This establishes the nonce store only. Edge Function currently rejects all operations.
-- Before enabling gateway, implement authenticated server-role access and invoke
-- claim_gateway_nonce atomically for each signed request to prevent replay.
