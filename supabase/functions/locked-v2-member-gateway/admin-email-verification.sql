-- Apply in the existing Locked V2 membership project after deploying its Gateway handler.
-- This patch reuses the existing email_accounts, email_sessions and members tables.
BEGIN;

CREATE OR REPLACE FUNCTION locked_v2.issue_session(p_member_id text, p_token_hash text, p_expires_at bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'pg_catalog', 'locked_v2'
AS $function$
DECLARE
 now_ms bigint := (extract(epoch from clock_timestamp())*1000)::bigint;
 previous_expiry bigint;
BEGIN
 IF p_member_id IS NULL OR p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$'
    OR p_expires_at IS NULL OR p_expires_at <= now_ms THEN RAISE EXCEPTION 'INVALID_SESSION'; END IF;
 -- A member row serializes device admission with other logins and revocations.
 PERFORM 1 FROM locked_v2.members WHERE id=p_member_id AND suspended=0 AND status<>'suspended' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_LOGIN'; END IF;
 DELETE FROM locked_v2.email_sessions WHERE member_id=p_member_id AND expires_at<=now_ms;
 DELETE FROM locked_v2.email_sessions WHERE token_hash IN (
  SELECT token_hash FROM locked_v2.email_sessions WHERE member_id=p_member_id
  ORDER BY expires_at DESC, token_hash DESC OFFSET 1
 );
 SELECT max(expires_at) INTO previous_expiry FROM locked_v2.email_sessions WHERE member_id=p_member_id;
 INSERT INTO locked_v2.email_sessions(token_hash,member_id,expires_at)
 VALUES(p_token_hash,p_member_id,greatest(p_expires_at,coalesce(previous_expiry+1,p_expires_at)));
END $function$;

CREATE OR REPLACE FUNCTION locked_v2.revoke_sessions_on_password_change()
 RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'pg_catalog', 'locked_v2'
AS $function$
BEGIN
 PERFORM 1 FROM locked_v2.members WHERE id=NEW.id FOR UPDATE;
 DELETE FROM locked_v2.email_sessions WHERE member_id=NEW.id;
 RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION locked_v2.revoke_sessions_on_suspension()
 RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'pg_catalog', 'locked_v2'
AS $function$
BEGIN
 DELETE FROM locked_v2.email_sessions WHERE member_id=NEW.id;
 RETURN NEW;
END $function$;

DROP TRIGGER IF EXISTS revoke_sessions_on_password_change ON locked_v2.email_accounts;
CREATE TRIGGER revoke_sessions_on_password_change
 AFTER UPDATE OF password_hash,salt ON locked_v2.email_accounts
 FOR EACH ROW WHEN (OLD.password_hash IS DISTINCT FROM NEW.password_hash OR OLD.salt IS DISTINCT FROM NEW.salt)
 EXECUTE FUNCTION locked_v2.revoke_sessions_on_password_change();

DROP TRIGGER IF EXISTS revoke_sessions_on_suspension ON locked_v2.members;
CREATE TRIGGER revoke_sessions_on_suspension
 AFTER UPDATE OF suspended,status ON locked_v2.members FOR EACH ROW
 WHEN ((NEW.suspended<>0 OR NEW.status='suspended') AND OLD.suspended=0 AND OLD.status<>'suspended')
 EXECUTE FUNCTION locked_v2.revoke_sessions_on_suspension();

REVOKE ALL ON FUNCTION locked_v2.issue_session(text,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION locked_v2.revoke_sessions_on_password_change() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION locked_v2.revoke_sessions_on_suspension() FROM PUBLIC,anon,authenticated,service_role;

-- Invalidate sessions belonging to members that were already suspended at rollout.
DELETE FROM locked_v2.email_sessions s USING locked_v2.members m
 WHERE s.member_id=m.id AND (m.suspended<>0 OR m.status='suspended');

CREATE OR REPLACE FUNCTION public.locked_v2_gateway(p_site text, p_op text, p jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'locked_v2'
AS $function$
DECLARE
 now_ms bigint := (extract(epoch from clock_timestamp())*1000)::bigint;
 mid text; m jsonb; target jsonb; r jsonb; v record; prior record;
 rate_key text; attempts integer; ident text; action text; note text; opid text;
 n bigint; expiry bigint; new_status text;
BEGIN
 IF current_setting('request.jwt.claim.role',true) IS DISTINCT FROM 'service_role' AND
    coalesce(current_setting('request.jwt.claims',true),'{}')::jsonb->>'role' IS DISTINCT FROM 'service_role' THEN
  RAISE EXCEPTION 'GATEWAY_UNAUTHORIZED';
 END IF;
 IF p_site<>'appgprj_6ad569d4c89c8191a573bd4568f3bcda' OR p_site IS NULL THEN RAISE EXCEPTION 'SITE_DENIED'; END IF;
 IF p_op='nonce' THEN
  IF length(coalesce(p->>'nonce',''))<>36 THEN RAISE EXCEPTION 'INVALID_NONCE'; END IF;
  -- Bounded cleanup; expired rows are no longer valid signatures (60s skew).
  DELETE FROM locked_v2.gateway_nonces WHERE ctid IN (SELECT ctid FROM locked_v2.gateway_nonces WHERE expires_at<now_ms LIMIT 100);
  RETURN jsonb_build_object('claimed',locked_v2.claim_gateway_nonce(p_site,p->>'nonce',now_ms));
 END IF;
 IF p_op='credential_lookup' OR p_op='registration_limit' THEN
  rate_key:=p_op||':'||lower(trim(p->>'email'));
  INSERT INTO locked_v2.gateway_rate_limits(key,window_ms,attempts) VALUES(rate_key,now_ms,1)
  ON CONFLICT(key) DO UPDATE SET window_ms=CASE WHEN locked_v2.gateway_rate_limits.window_ms<now_ms-900000 THEN now_ms ELSE locked_v2.gateway_rate_limits.window_ms END,
   attempts=CASE WHEN locked_v2.gateway_rate_limits.window_ms<now_ms-900000 THEN 1 ELSE least(11,locked_v2.gateway_rate_limits.attempts+1) END RETURNING gateway_rate_limits.attempts INTO attempts;
  IF attempts>10 THEN RETURN jsonb_build_object('error','RATE_LIMITED'); END IF;
  IF p_op='registration_limit' THEN RETURN '{}'::jsonb; END IF;
  SELECT * INTO v FROM locked_v2.login_identity(p->>'email');
  IF NOT FOUND THEN RETURN '{}'::jsonb; END IF;
  RETURN jsonb_build_object('id',v.member_id,'salt',v.salt,'passwordHash',v.password_hash);
 END IF;
 IF p_op='register' THEN
  IF (p->>'id')!~'^[0-9a-f-]{36}$' OR (p->>'passwordHash')!~'^[0-9a-f]{64}$' OR length(coalesce(p->>'salt',''))<>36 THEN RAISE EXCEPTION 'INVALID_REGISTRATION'; END IF;
  mid:=locked_v2.register_member(p->>'id',p->>'email',p->>'passwordHash',p->>'salt',now_ms);
  RETURN locked_v2.member_view(mid);
 END IF;
 IF p_op='login_session' THEN
  SELECT id,email INTO mid,rate_key FROM locked_v2.members
   WHERE id=p->>'id' AND suspended=0 AND status<>'suspended' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_LOGIN'; END IF;
  -- Older deployed Gateway handlers can continue to sign in during a staged rollout.
  -- The upgraded handler proves that the credential it verified is still current.
  IF p ? 'credentialHash' AND NOT EXISTS (
   SELECT 1 FROM locked_v2.email_accounts WHERE id=mid AND password_hash=p->>'credentialHash'
  ) THEN RAISE EXCEPTION 'INVALID_LOGIN'; END IF;
  IF (p->>'tokenHash')!~'^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'INVALID_SESSION'; END IF;
  PERFORM locked_v2.issue_session(mid,p->>'tokenHash',now_ms+604800000);
  DELETE FROM locked_v2.gateway_rate_limits WHERE key='credential_lookup:'||lower(trim(rate_key));
  UPDATE locked_v2.members SET last_login_at=greatest(coalesce(last_login_at,0),now_ms) WHERE id=mid;
  RETURN locked_v2.member_view(mid);
 END IF;
 -- Every remaining operation derives member identity from the hashed session.
 SELECT s.member_id INTO mid FROM locked_v2.email_sessions s WHERE s.token_hash=p->>'tokenHash' AND s.expires_at>now_ms;
 IF NOT FOUND THEN RAISE EXCEPTION 'LOGIN_REQUIRED'; END IF;
 m:=locked_v2.member_view(mid);
 IF m IS NULL OR m->>'status'='suspended' OR coalesce((m->>'suspended')::integer,0)<>0 THEN RAISE EXCEPTION 'LOGIN_REQUIRED'; END IF;
 IF p_op='logout' THEN PERFORM locked_v2.revoke_session(p->>'tokenHash'); RETURN '{}'::jsonb; END IF;
 -- Only a verified session and protected Gateway configuration can provision UUID admin.
 IF p->>'adminUuid'=mid AND (p->>'adminUuid')~'^[0-9a-f-]{36}$' AND m->>'status'<>'suspended' AND m->>'role'<>'admin' THEN
  INSERT INTO locked_v2.admin_actions VALUES('admin-provision-'||mid,mid,mid,'admin_provision','Protected Gateway UUID after authenticated session',m::text,'{"role":"admin"}',now_ms) ON CONFLICT DO NOTHING;
  UPDATE locked_v2.members SET role='admin' WHERE id=mid;
  m:=locked_v2.member_view(mid);
 END IF;
 -- Touch authenticated activity at most every 15 minutes. A new Taipei
 -- calendar day bypasses the throttle, including sessions opened near midnight.
 IF p_op IN ('session','member_state') THEN
  UPDATE locked_v2.members SET last_login_at=now_ms
   WHERE id=mid AND coalesce(last_login_at,0)<now_ms
   AND (coalesce(last_login_at,0)<=now_ms-900000
     OR (to_timestamp(coalesce(last_login_at,0)/1000.0) AT TIME ZONE 'Asia/Taipei')::date
        <> (to_timestamp(now_ms/1000.0) AT TIME ZONE 'Asia/Taipei')::date);
 END IF;
 IF p_op='session' THEN RETURN locked_v2.member_view(mid); END IF;
 IF p_op='member_state' THEN
  IF coalesce((p->>'open')::boolean,false) THEN UPDATE locked_v2.members SET opens_count=opens_count+1 WHERE id=mid; END IF;
  RETURN jsonb_build_object('member',locked_v2.member_view(mid),'recent',coalesce((SELECT jsonb_agg(x) FROM (SELECT * FROM locked_v2.analysis_history WHERE member_id=mid ORDER BY created_at DESC,id DESC LIMIT 25)x),'[]'::jsonb));
 END IF;
 IF p_op='recent' THEN RETURN coalesce((SELECT jsonb_agg(x) FROM (SELECT * FROM locked_v2.analysis_history WHERE member_id=mid ORDER BY created_at DESC,id DESC LIMIT 100)x),'[]'::jsonb); END IF;
 IF p_op IN ('can_read','start','finish') THEN
  IF m->>'status' IN ('suspended','pending','expired') THEN RAISE EXCEPTION 'MEMBER_NOT_ENTITLED'; END IF;
  IF m->>'role'<>'admin' AND m->>'status'<>'active' AND (m->>'remaining')::integer<=0 AND NOT EXISTS(SELECT 1 FROM locked_v2.member_analyses WHERE member_id=mid AND stock_id=p->>'stockId' AND trade_date=p->>'tradeDate') THEN RAISE EXCEPTION 'TRIAL_QUOTA_EXHAUSTED'; END IF;
  IF p_op='start' THEN
   UPDATE locked_v2.members SET last_request_at=now_ms WHERE id=mid AND last_request_at<now_ms-500;
   IF NOT FOUND THEN RAISE EXCEPTION 'RATE_LIMITED'; END IF;
  END IF;
  IF p_op='finish' THEN
   IF (p->>'stockId')!~'^([0-9]{4,6}|00[0-9]{2,4}[A-Z])$' OR (p->>'tradeDate')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'INVALID_ANALYSIS_ARGUMENT'; END IF;
   PERFORM locked_v2.record_analysis(mid,p->>'stockId',p->>'tradeDate',left(coalesce(p->>'companyName',''),100),now_ms);
  END IF;
  RETURN locked_v2.member_view(mid);
 END IF;
 IF p_op LIKE 'admin_%' THEN
  IF m->>'role'<>'admin' OR m->>'status'='suspended' THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  IF p_op='admin_list' THEN
   IF coalesce(p->>'memberId','')<>'' THEN RETURN jsonb_build_object('member',locked_v2.member_view(p->>'memberId'),'history',coalesce((SELECT jsonb_agg(x) FROM (SELECT * FROM locked_v2.analysis_history WHERE member_id=p->>'memberId' ORDER BY created_at DESC LIMIT 100)x),'[]'::jsonb)); END IF;
   RETURN jsonb_build_object('members',coalesce((SELECT jsonb_agg(locked_v2.member_view(x.id)) FROM (SELECT id FROM locked_v2.members WHERE email ILIKE '%'||left(coalesce(p->>'q',''),254)||'%' ORDER BY created_at DESC LIMIT 100)x WHERE coalesce(p->>'status','all')='all' OR locked_v2.member_view(x.id)->>'status'=p->>'status'),'[]'::jsonb),
   'actions',coalesce((SELECT jsonb_agg(x) FROM (SELECT a.*,m.email,actor.email as actor_email FROM locked_v2.admin_actions a JOIN locked_v2.members m ON m.id=a.member_id LEFT JOIN locked_v2.members actor ON actor.id=a.actor_id ORDER BY a.created_at DESC LIMIT 100)x),'[]'::jsonb));
  END IF;
  IF p_op<>'admin_action' THEN RAISE EXCEPTION 'OPERATION_DENIED'; END IF;
  action:=p->>'action';note:=trim(coalesce(p->>'note',''));opid:=p->>'operationId';ident:=p->>'memberId';
  IF action NOT IN ('activate','set_expiry','to_trial','add_quota','set_quota','suspend','restore','pending','verify_email') OR note='' OR length(note)>300 OR opid!~'^[a-zA-Z0-9-]{16,80}$' THEN RAISE EXCEPTION 'INVALID_ADMIN_ACTION'; END IF;
  SELECT * INTO v FROM locked_v2.members WHERE id=ident FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'MEMBER_NOT_FOUND'; END IF;
  target:=locked_v2.member_view(ident);
  SELECT * INTO prior FROM locked_v2.admin_actions WHERE id=opid;
  IF FOUND THEN
   IF prior.actor_id<>mid OR prior.member_id<>ident OR prior.action<>action THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
   RETURN jsonb_build_object('ok',true,'member',target);
  END IF;
  IF ident=mid AND action IN ('suspend','pending') THEN RAISE EXCEPTION 'CANNOT_DISABLE_SELF'; END IF;
  IF action='verify_email' THEN
   UPDATE locked_v2.email_accounts SET verified=1 WHERE id=ident;
  ELSIF action IN ('activate','set_expiry') THEN
   IF p ? 'expiresAt' THEN expiry:=(p->>'expiresAt')::bigint;
   ELSIF (p->>'days')::integer IN (30,90) THEN expiry:= (extract(epoch from ((date_trunc('day',now() AT TIME ZONE 'Asia/Taipei')+ interval '1 day'-interval '1 millisecond'+make_interval(days=>(p->>'days')::integer)) AT TIME ZONE 'Asia/Taipei'))*1000)::bigint;
   ELSE RAISE EXCEPTION 'INVALID_EXPIRY'; END IF;
   IF expiry<0 OR expiry>0 AND expiry<=now_ms THEN RAISE EXCEPTION 'INVALID_EXPIRY'; END IF;
   UPDATE locked_v2.members SET status='active',suspended=0,expires_at=expiry WHERE id=ident;
   INSERT INTO locked_v2.membership_periods VALUES(opid,ident,now_ms,expiry,mid,now_ms);
  ELSIF action IN ('to_trial','add_quota','set_quota') THEN
   n:=coalesce((CASE WHEN action='add_quota' THEN p->>'delta' ELSE p->>'quota' END)::bigint,5);
   IF abs(n)>100000 OR action<>'add_quota' AND n<0 THEN RAISE EXCEPTION 'INVALID_QUOTA'; END IF;
   IF action='to_trial' THEN UPDATE locked_v2.members SET status='trial',suspended=0,expires_at=0,credits=(target->>'used')::integer+n WHERE id=ident;
   ELSIF action='add_quota' THEN UPDATE locked_v2.members SET credits=greatest((target->>'used')::integer,credits+n) WHERE id=ident;
   ELSE UPDATE locked_v2.members SET credits=n WHERE id=ident; END IF;
  ELSIF action='suspend' THEN UPDATE locked_v2.members SET status='suspended',suspended=1 WHERE id=ident;
  ELSIF action='pending' THEN UPDATE locked_v2.members SET status='pending',suspended=0 WHERE id=ident;
  ELSE
   SELECT (before_state::jsonb->>'status') INTO new_status FROM locked_v2.admin_actions WHERE member_id=ident AND action='suspend' ORDER BY created_at DESC LIMIT 1;
   IF new_status IS NULL OR new_status NOT IN ('trial','active','pending','expired') THEN new_status:='trial'; END IF;
   UPDATE locked_v2.members SET status=new_status,suspended=0 WHERE id=ident;
  END IF;
  IF action IN ('activate','to_trial') OR action='add_quota' AND n>0 THEN
   UPDATE locked_v2.email_accounts SET verified=1 WHERE id=ident;
  END IF;
  INSERT INTO locked_v2.admin_actions VALUES(opid,ident,mid,action,note,target::text,locked_v2.member_view(ident)::text,now_ms);
  RETURN jsonb_build_object('ok',true,'member',locked_v2.member_view(ident));
 END IF;
 RAISE EXCEPTION 'OPERATION_DENIED';
END $function$;
REVOKE ALL ON FUNCTION public.locked_v2_gateway(text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.locked_v2_gateway(text,text,jsonb) TO service_role;
COMMIT;
