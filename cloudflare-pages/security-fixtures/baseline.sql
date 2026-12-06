CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA locked_v2;CREATE TABLE locked_v2.members (id text NOT NULL,email text NOT NULL,credits integer NOT NULL DEFAULT 5,expires_at bigint NOT NULL DEFAULT 0,suspended integer NOT NULL DEFAULT 0,created_at bigint NOT NULL,last_request_at bigint NOT NULL DEFAULT 0,status text NOT NULL DEFAULT 'trial'::text,role text NOT NULL DEFAULT 'member'::text,last_login_at bigint,opens_count integer NOT NULL DEFAULT 0);ALTER TABLE locked_v2.members ADD CONSTRAINT members_credits_check CHECK ((credits >= 0));
ALTER TABLE locked_v2.members ADD CONSTRAINT members_pkey PRIMARY KEY (id);
ALTER TABLE locked_v2.members ADD CONSTRAINT members_suspended_check CHECK ((suspended = ANY (ARRAY[0, 1])));
CREATE TABLE locked_v2.admin_actions (id text NOT NULL,member_id text NOT NULL,actor_id text NOT NULL,action text NOT NULL,note text NOT NULL,before_state text NOT NULL,after_state text NOT NULL,created_at bigint NOT NULL);ALTER TABLE locked_v2.admin_actions ADD CONSTRAINT admin_actions_member_id_fkey FOREIGN KEY (member_id) REFERENCES locked_v2.members(id);
ALTER TABLE locked_v2.admin_actions ADD CONSTRAINT admin_actions_pkey PRIMARY KEY (id);
CREATE TABLE locked_v2.analysis_history (id text NOT NULL,member_id text NOT NULL,stock_id text NOT NULL,company_name text NOT NULL,trade_date text NOT NULL,charged integer NOT NULL,created_at bigint NOT NULL);ALTER TABLE locked_v2.analysis_history ADD CONSTRAINT analysis_history_charged_check CHECK ((charged = ANY (ARRAY[0, 1])));
ALTER TABLE locked_v2.analysis_history ADD CONSTRAINT analysis_history_member_id_fkey FOREIGN KEY (member_id) REFERENCES locked_v2.members(id);
ALTER TABLE locked_v2.analysis_history ADD CONSTRAINT analysis_history_pkey PRIMARY KEY (id);
CREATE TABLE locked_v2.email_accounts (id text NOT NULL,email text NOT NULL,password_hash text NOT NULL,salt text NOT NULL,verified integer NOT NULL DEFAULT 0,created_at bigint NOT NULL);ALTER TABLE locked_v2.email_accounts ADD CONSTRAINT email_accounts_email_key UNIQUE (email);
ALTER TABLE locked_v2.email_accounts ADD CONSTRAINT email_accounts_id_fkey FOREIGN KEY (id) REFERENCES locked_v2.members(id) ON DELETE CASCADE;
ALTER TABLE locked_v2.email_accounts ADD CONSTRAINT email_accounts_pkey PRIMARY KEY (id);
ALTER TABLE locked_v2.email_accounts ADD CONSTRAINT email_accounts_verified_check CHECK ((verified = ANY (ARRAY[0, 1])));
CREATE TABLE locked_v2.email_sessions (token_hash text NOT NULL,member_id text NOT NULL,expires_at bigint NOT NULL);ALTER TABLE locked_v2.email_sessions ADD CONSTRAINT email_sessions_member_id_fkey FOREIGN KEY (member_id) REFERENCES locked_v2.members(id) ON DELETE CASCADE;
ALTER TABLE locked_v2.email_sessions ADD CONSTRAINT email_sessions_pkey PRIMARY KEY (token_hash);
CREATE TABLE locked_v2.email_verifications (token_hash text NOT NULL,member_id text NOT NULL,expires_at bigint NOT NULL);ALTER TABLE locked_v2.email_verifications ADD CONSTRAINT email_verifications_member_id_fkey FOREIGN KEY (member_id) REFERENCES locked_v2.members(id) ON DELETE CASCADE;
ALTER TABLE locked_v2.email_verifications ADD CONSTRAINT email_verifications_pkey PRIMARY KEY (token_hash);
CREATE TABLE locked_v2.gateway_nonces (site_id text NOT NULL,nonce text NOT NULL,received_at bigint NOT NULL,expires_at bigint NOT NULL);ALTER TABLE locked_v2.gateway_nonces ADD CONSTRAINT gateway_nonces_pkey PRIMARY KEY (site_id, nonce);
CREATE TABLE locked_v2.member_actions (id text NOT NULL,member_id text NOT NULL,actor_id text NOT NULL,action text NOT NULL,note text NOT NULL,created_at bigint NOT NULL);ALTER TABLE locked_v2.member_actions ADD CONSTRAINT member_actions_member_id_fkey FOREIGN KEY (member_id) REFERENCES locked_v2.members(id);
ALTER TABLE locked_v2.member_actions ADD CONSTRAINT member_actions_pkey PRIMARY KEY (id);
CREATE TABLE locked_v2.member_analyses (member_id text NOT NULL,stock_id text NOT NULL,trade_date text NOT NULL,charged integer NOT NULL,created_at bigint NOT NULL);ALTER TABLE locked_v2.member_analyses ADD CONSTRAINT member_analyses_charged_check CHECK ((charged = ANY (ARRAY[0, 1])));
ALTER TABLE locked_v2.member_analyses ADD CONSTRAINT member_analyses_member_id_fkey FOREIGN KEY (member_id) REFERENCES locked_v2.members(id);
ALTER TABLE locked_v2.member_analyses ADD CONSTRAINT member_analyses_pkey PRIMARY KEY (member_id, stock_id, trade_date);
CREATE TABLE locked_v2.membership_periods (id text NOT NULL,member_id text NOT NULL,starts_at bigint NOT NULL,expires_at bigint NOT NULL,actor_id text NOT NULL,created_at bigint NOT NULL);ALTER TABLE locked_v2.membership_periods ADD CONSTRAINT membership_periods_member_id_fkey FOREIGN KEY (member_id) REFERENCES locked_v2.members(id);
ALTER TABLE locked_v2.membership_periods ADD CONSTRAINT membership_periods_pkey PRIMARY KEY (id);
CREATE OR REPLACE FUNCTION locked_v2.register_member(p_id text, p_email text, p_password_hash text, p_salt text, p_now bigint)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'locked_v2'
AS $function$
BEGIN
 IF p_id IS NULL OR p_id='' OR p_email IS NULL OR length(p_email)>254 OR p_password_hash IS NULL OR p_salt IS NULL OR p_now<=0 THEN
 RAISE EXCEPTION 'INVALID_REGISTRATION'; END IF;
 INSERT INTO locked_v2.members(id,email,credits,expires_at,suspended,created_at,last_request_at,status,role)
 VALUES (p_id,lower(trim(p_email)),5,0,0,p_now,0,'trial','member');
 INSERT INTO locked_v2.email_accounts(id,email,password_hash,salt,verified,created_at)
 VALUES (p_id,lower(trim(p_email)),p_password_hash,p_salt,0,p_now);
 RETURN p_id;
END $function$;

CREATE OR REPLACE FUNCTION locked_v2.issue_session(p_member_id text, p_token_hash text, p_expires_at bigint)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'locked_v2'
AS $function$
BEGIN
 IF p_member_id IS NULL OR p_token_hash IS NULL OR length(p_token_hash)<>64 OR p_expires_at<=0 THEN RAISE EXCEPTION 'INVALID_SESSION'; END IF;
 INSERT INTO locked_v2.email_sessions(token_hash,member_id,expires_at)
 VALUES(p_token_hash,p_member_id,p_expires_at);
END $function$;

CREATE OR REPLACE FUNCTION locked_v2.redeem_verification(p_token_hash text, p_now bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'locked_v2'
AS $function$
DECLARE v_member_id text;
BEGIN
 SELECT member_id INTO v_member_id FROM locked_v2.email_verifications
 WHERE token_hash=p_token_hash AND expires_at>p_now FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE locked_v2.email_accounts SET verified=1 WHERE id=v_member_id;
 DELETE FROM locked_v2.email_verifications WHERE member_id=v_member_id;
 RETURN true;
END $function$;

CREATE OR REPLACE FUNCTION locked_v2.record_analysis(p_member_id text, p_stock_id text, p_trade_date text, p_company_name text, p_now_ms bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'locked_v2'
AS $function$
DECLARE
 v_member locked_v2.members%ROWTYPE;
 v_used integer;
 v_existing boolean;
 v_charged integer;
 v_event text;
BEGIN
 IF p_member_id IS NULL OR p_stock_id IS NULL OR p_trade_date IS NULL
    OR p_stock_id = '' OR p_trade_date = '' OR p_now_ms <= 0 THEN
   RAISE EXCEPTION 'INVALID_ANALYSIS_ARGUMENT';
 END IF;
 -- All consumption for a single member is serialized through the same row.
 SELECT * INTO v_member FROM locked_v2.members
  WHERE id=p_member_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MEMBER_NOT_FOUND'; END IF;
 IF v_member.suspended<>0 OR v_member.status IN ('suspended','pending') THEN
   RAISE EXCEPTION 'MEMBER_NOT_ENTITLED';
 END IF;
 IF v_member.status='expired' OR
    (v_member.status='active' AND v_member.expires_at>0 AND v_member.expires_at<=p_now_ms) THEN
   RAISE EXCEPTION 'MEMBER_EXPIRED';
 END IF;
 IF v_member.role<>'admin' AND v_member.status NOT IN ('active','trial') THEN
   RAISE EXCEPTION 'MEMBER_NOT_ENTITLED';
 END IF;
 SELECT EXISTS (
   SELECT 1 FROM locked_v2.member_analyses
    WHERE member_id=p_member_id AND stock_id=p_stock_id AND trade_date=p_trade_date
 ) INTO v_existing;
 SELECT COUNT(*)::integer INTO v_used FROM locked_v2.member_analyses
  WHERE member_id=p_member_id AND charged=1;
 IF v_member.role='admin' OR v_member.status='active' OR v_existing THEN
   v_charged:=0;
 ELSIF v_member.status='trial' AND v_used<v_member.credits THEN
   v_charged:=1;
 ELSE
   RAISE EXCEPTION 'TRIAL_QUOTA_EXHAUSTED';
 END IF;
 v_event:=gen_random_uuid()::text;
 INSERT INTO locked_v2.analysis_history(
  id,member_id,stock_id,company_name,trade_date,charged,created_at
 ) VALUES (v_event,p_member_id,p_stock_id,COALESCE(p_company_name,''),p_trade_date,v_charged,p_now_ms);
 INSERT INTO locked_v2.member_analyses(
  member_id,stock_id,trade_date,charged,created_at
 ) VALUES (p_member_id,p_stock_id,p_trade_date,v_charged,p_now_ms)
 ON CONFLICT (member_id,stock_id,trade_date) DO NOTHING;
 RETURN jsonb_build_object('event_id',v_event,'charged',v_charged,
    'remaining',GREATEST(0,v_member.credits-v_used-v_charged),
    'previously_analyzed',v_existing);
END;
$function$;

CREATE OR REPLACE FUNCTION locked_v2.claim_gateway_nonce(p_site_id text, p_nonce text, p_now_ms bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'locked_v2'
AS $function$
BEGIN
 IF p_site_id IS NULL OR p_site_id='' OR p_nonce IS NULL OR p_nonce='' OR p_now_ms<=0 THEN RETURN false; END IF;
 INSERT INTO locked_v2.gateway_nonces(site_id,nonce,received_at,expires_at)
 VALUES(p_site_id,p_nonce,p_now_ms,p_now_ms+120000)
 ON CONFLICT DO NOTHING;
 RETURN FOUND;
END;$function$;

CREATE OR REPLACE FUNCTION locked_v2.session_member(p_token_hash text, p_now_ms bigint)
 RETURNS TABLE(member_id text, email text, role text, status text, credits integer, used bigint, remaining bigint, expires_at bigint, suspended integer, verified integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'locked_v2'
AS $function$
SELECT m.id,m.email,m.role,m.status,m.credits,
 (SELECT count(*) FROM locked_v2.member_analyses ma WHERE ma.member_id=m.id AND ma.charged=1),
 greatest(0::bigint,m.credits::bigint-(SELECT count(*) FROM locked_v2.member_analyses ma WHERE ma.member_id=m.id AND ma.charged=1)),
 m.expires_at,m.suspended,a.verified
FROM locked_v2.email_sessions s
JOIN locked_v2.members m ON m.id=s.member_id
JOIN locked_v2.email_accounts a ON a.id=m.id
WHERE s.token_hash=p_token_hash AND s.expires_at>p_now_ms
LIMIT 1
$function$;

CREATE OR REPLACE FUNCTION locked_v2.login_identity(p_email text)
 RETURNS TABLE(member_id text, password_hash text, salt text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'locked_v2'
AS $function$
 SELECT a.id,a.password_hash,a.salt
 FROM locked_v2.email_accounts a
 JOIN locked_v2.members m ON m.id=a.id
 WHERE a.email=lower(trim(p_email)) AND m.suspended=0 LIMIT 1
$function$;

CREATE OR REPLACE FUNCTION locked_v2.revoke_session(p_token_hash text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'locked_v2'
AS $function$
BEGIN
 DELETE FROM locked_v2.email_sessions WHERE token_hash=p_token_hash;
 RETURN FOUND;
END $function$;
