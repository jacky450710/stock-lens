-- Isolated project hjlsuzqnomxfqpskposg only. No D1 or V1 data.
CREATE TABLE locked_v2.gateway_rate_limits (
 key text PRIMARY KEY, window_ms bigint NOT NULL, attempts integer NOT NULL
);
ALTER TABLE locked_v2.gateway_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON locked_v2.gateway_rate_limits FROM PUBLIC,anon,authenticated,service_role;
DO $$ DECLARE t record; BEGIN
 FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='locked_v2' LOOP
  EXECUTE format('ALTER TABLE locked_v2.%I ENABLE ROW LEVEL SECURITY',t.tablename);
  EXECUTE format('REVOKE ALL ON locked_v2.%I FROM PUBLIC,anon,authenticated,service_role',t.tablename);
 END LOOP;
END $$;
CREATE OR REPLACE FUNCTION locked_v2.member_view(p_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,locked_v2 AS $$
 SELECT to_jsonb(v)||jsonb_build_object('quota',v.credits,'remaining',greatest(0,v.credits-v.used),
 'mode',CASE WHEN v.status='suspended' THEN 'unauthorized' WHEN v.role='admin' THEN 'admin' WHEN v.status='active' THEN 'member' WHEN v.status='trial' AND v.credits>v.used THEN 'trial' ELSE 'unauthorized' END,
 'canAnalyze',v.status<>'suspended' AND (v.role='admin' OR v.status='active' OR v.status='trial' AND v.credits>v.used))
 FROM (SELECT m.*,a.verified,(SELECT count(*) FROM locked_v2.member_analyses x WHERE x.member_id=m.id AND charged=1) AS used,
 (SELECT count(*) FROM locked_v2.analysis_history x WHERE x.member_id=m.id) AS analysis_count,
 (SELECT max(created_at) FROM locked_v2.analysis_history x WHERE x.member_id=m.id) AS last_analysis_at
 FROM locked_v2.members m JOIN locked_v2.email_accounts a ON a.id=m.id) base
 CROSS JOIN LATERAL (SELECT base.id,base.email,base.credits,base.role,base.expires_at,base.suspended,base.created_at,base.last_login_at,base.opens_count,base.verified,base.used,base.analysis_count,base.last_analysis_at,
 CASE WHEN base.suspended<>0 THEN 'suspended' WHEN base.status='active' AND base.expires_at>0 AND base.expires_at<=(extract(epoch from clock_timestamp())*1000)::bigint THEN 'expired' ELSE base.status END AS status) v
 WHERE v.id=p_id
$$;
REVOKE ALL ON FUNCTION locked_v2.member_view(text) FROM PUBLIC,anon,authenticated,service_role;
-- Narrow, service-role-only RPC. Private tables never exposed to Data API.
CREATE FUNCTION public.locked_v2_gateway(p_site text,p_op text,p jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,locked_v2 AS $$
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
   attempts=CASE WHEN locked_v2.gateway_rate_limits.window_ms<now_ms-900000 THEN 1 ELSE locked_v2.gateway_rate_limits.attempts+1 END RETURNING gateway_rate_limits.attempts INTO attempts;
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
  SELECT id INTO mid FROM locked_v2.members WHERE id=p->>'id' AND suspended=0;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_LOGIN'; END IF;
  IF (p->>'tokenHash')!~'^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'INVALID_SESSION'; END IF;
  PERFORM locked_v2.issue_session(mid,p->>'tokenHash',now_ms+604800000);
  UPDATE locked_v2.members SET last_login_at=now_ms WHERE id=mid;
  RETURN locked_v2.member_view(mid);
 END IF;
 -- Every remaining operation derives member identity from the hashed session.
 SELECT s.member_id INTO mid FROM locked_v2.email_sessions s WHERE s.token_hash=p->>'tokenHash' AND s.expires_at>now_ms;
 IF NOT FOUND THEN RAISE EXCEPTION 'LOGIN_REQUIRED'; END IF;
 m:=locked_v2.member_view(mid);
 IF m IS NULL THEN RAISE EXCEPTION 'LOGIN_REQUIRED'; END IF;
 IF p_op='logout' THEN PERFORM locked_v2.revoke_session(p->>'tokenHash'); RETURN '{}'::jsonb; END IF;
 -- Only a verified session and protected Gateway configuration can provision UUID admin.
 IF p->>'adminUuid'=mid AND (p->>'adminUuid')~'^[0-9a-f-]{36}$' AND m->>'status'<>'suspended' AND m->>'role'<>'admin' THEN
  INSERT INTO locked_v2.admin_actions VALUES('admin-provision-'||mid,mid,mid,'admin_provision','Protected Gateway UUID after authenticated session',m::text,'{"role":"admin"}',now_ms) ON CONFLICT DO NOTHING;
  UPDATE locked_v2.members SET role='admin' WHERE id=mid;
  m:=locked_v2.member_view(mid);
 END IF;
 IF p_op='session' THEN RETURN m; END IF;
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
  IF action NOT IN ('activate','set_expiry','to_trial','add_quota','set_quota','suspend','restore','pending') OR note='' OR length(note)>300 OR opid!~'^[a-zA-Z0-9-]{16,80}$' THEN RAISE EXCEPTION 'INVALID_ADMIN_ACTION'; END IF;
  SELECT * INTO v FROM locked_v2.members WHERE id=ident FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'MEMBER_NOT_FOUND'; END IF;
  target:=locked_v2.member_view(ident);
  SELECT * INTO prior FROM locked_v2.admin_actions WHERE id=opid;
  IF FOUND THEN
   IF prior.actor_id<>mid OR prior.member_id<>ident OR prior.action<>action THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
   RETURN jsonb_build_object('ok',true,'member',target);
  END IF;
  IF ident=mid AND action IN ('suspend','pending') THEN RAISE EXCEPTION 'CANNOT_DISABLE_SELF'; END IF;
  IF action IN ('activate','set_expiry') THEN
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
  INSERT INTO locked_v2.admin_actions VALUES(opid,ident,mid,action,note,target::text,locked_v2.member_view(ident)::text,now_ms);
  RETURN jsonb_build_object('ok',true,'member',locked_v2.member_view(ident));
 END IF;
 RAISE EXCEPTION 'OPERATION_DENIED';
END $$;
REVOKE ALL ON FUNCTION public.locked_v2_gateway(text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.locked_v2_gateway(text,text,jsonb) TO service_role;
