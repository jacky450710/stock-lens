-- Stock Lens membership for Supabase Auth.
create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  credits integer not null default 5 check (credits >= 0),
  expires_at timestamptz,
  suspended boolean not null default false,
  role text not null default 'member' check (role in ('member','admin')),
  created_at timestamptz not null default now(),
  last_request_at timestamptz
);

create table public.analysis_usage (
  member_id uuid not null references public.profiles(id) on delete cascade,
  stock_id text not null check (stock_id ~ '^[0-9A-Za-z]{4,10}$'),
  trade_date date not null,
  charged boolean not null,
  created_at timestamptz not null default now(),
  primary key (member_id, stock_id, trade_date)
);

create table public.member_actions (
  id uuid primary key,
  member_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  action text not null check (action in ('extend','gift','suspend','resume')),
  note text not null check (char_length(note) between 1 and 300),
  created_at timestamptz not null default now()
);

create index idx_profiles_email on public.profiles (lower(email));
create index idx_member_actions_created_at on public.member_actions (created_at desc);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  insert into public.profiles(id,email,role)
  values(new.id,coalesce(new.email,''),case when lower(coalesce(new.email,''))='jacky450710@gmail.com' then 'admin' else 'member' end)
  on conflict(id) do update set email=excluded.email,
    role=case when lower(excluded.email)='jacky450710@gmail.com' then 'admin' else public.profiles.role end;
  return new;
end $$;

create trigger on_auth_user_created after insert or update of email on auth.users
for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.analysis_usage enable row level security;
alter table public.member_actions enable row level security;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select exists(select 1 from public.profiles where id=auth.uid() and role='admin')
$$;

create policy profiles_read_own on public.profiles for select to authenticated
using (id=auth.uid() or (select public.is_admin()));
create policy usage_read_own on public.analysis_usage for select to authenticated
using (member_id=auth.uid() or (select public.is_admin()));
create policy actions_read_admin on public.member_actions for select to authenticated
using ((select public.is_admin()));

create or replace function public.consume_analysis(p_stock_id text,p_trade_date date)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.profiles%rowtype; used_count integer; is_charged boolean;
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;
  if p_stock_id !~ '^[0-9A-Za-z]{4,10}$' then raise exception 'INVALID_STOCK'; end if;
  select * into p from public.profiles where id=auth.uid() for update;
  if not found then raise exception 'MEMBER_NOT_FOUND'; end if;
  if p.suspended then raise exception 'ACCOUNT_SUSPENDED'; end if;
  if exists(select 1 from public.analysis_usage where member_id=p.id and stock_id=p_stock_id and trade_date=p_trade_date) then
    select count(*) into used_count from public.analysis_usage where member_id=p.id and charged;
    return jsonb_build_object('remaining',greatest(0,p.credits-used_count),'active',coalesce(p.expires_at>now(),false),'duplicate',true);
  end if;
  is_charged:=not coalesce(p.expires_at>now(),false);
  if is_charged then
    select count(*) into used_count from public.analysis_usage where member_id=p.id and charged;
    if used_count>=p.credits then raise exception 'TRIAL_EXHAUSTED'; end if;
  end if;
  insert into public.analysis_usage(member_id,stock_id,trade_date,charged) values(p.id,p_stock_id,p_trade_date,is_charged);
  select count(*) into used_count from public.analysis_usage where member_id=p.id and charged;
  return jsonb_build_object('remaining',greatest(0,p.credits-used_count),'active',coalesce(p.expires_at>now(),false),'duplicate',false);
end $$;

create or replace function public.admin_adjust_member(p_member_id uuid,p_action text,p_note text,p_operation_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare inserted integer;
begin
  if not public.is_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  if p_action not in ('extend','gift','suspend','resume') or char_length(trim(p_note)) not between 1 and 300 then raise exception 'INVALID_ACTION'; end if;
  insert into public.member_actions(id,member_id,actor_id,action,note) values(p_operation_id,p_member_id,auth.uid(),p_action,trim(p_note)) on conflict(id) do nothing;
  get diagnostics inserted=row_count;
  if inserted=1 then
    update public.profiles set
      expires_at=case when p_action='extend' then greatest(coalesce(expires_at,now()),now())+interval '30 days' else expires_at end,
      credits=credits+case when p_action='gift' then 5 else 0 end,
      suspended=case when p_action='suspend' then true when p_action='resume' then false else suspended end
    where id=p_member_id;
  end if;
  return (select to_jsonb(p) from public.profiles p where id=p_member_id);
end $$;

revoke all on function public.consume_analysis(text,date) from public;
revoke all on function public.admin_adjust_member(uuid,text,text,uuid) from public;
revoke all on function public.is_admin() from public;
grant execute on function public.consume_analysis(text,date) to authenticated;
grant execute on function public.admin_adjust_member(uuid,text,text,uuid) to authenticated;
grant execute on function public.is_admin() to authenticated;

revoke execute on function public.handle_new_user() from anon, authenticated;
revoke execute on function public.is_admin() from anon;
revoke execute on function public.consume_analysis(text,date) from anon;
revoke execute on function public.admin_adjust_member(uuid,text,text,uuid) from anon;
create index if not exists idx_member_actions_member_id on public.member_actions(member_id);
create index if not exists idx_member_actions_actor_id on public.member_actions(actor_id);
revoke all on table public.profiles, public.analysis_usage, public.member_actions from anon;
revoke all on table public.profiles, public.analysis_usage, public.member_actions from authenticated;
grant select on table public.profiles, public.analysis_usage, public.member_actions to authenticated;
