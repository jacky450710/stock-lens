-- Existing roles remain data-driven in public.profiles; registration never grants
-- authority based on an email address.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  insert into public.profiles(id,email)
  values(new.id,coalesce(new.email,''))
  on conflict(id) do update set email=excluded.email;
  return new;
end $$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.is_admin() from public, anon, authenticated;
