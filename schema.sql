-- Naturub production monitor: database setup.
-- Supabase > SQL Editor > New query > paste all of this > Run. Safe to run again.

create schema if not exists private;

-- 1. Who may use the app. Change roles in Table Editor > staff.
create table if not exists public.staff (
  id    uuid primary key references auth.users(id) on delete cascade,
  email text,
  role  text not null default 'none' check (role in ('none','viewer','operator','supervisor'))
);

-- 2. All app data. One row per machine, operator, machine-week, shift allocation and shift attendance.
create table if not exists public.docs (
  path       text primary key,
  col        text not null,
  id         text not null,
  data       jsonb not null check (jsonb_typeof(data) = 'object'),
  rev        bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  check (path = col || '/' || id)
);
create index if not exists docs_col on public.docs (col);
create index if not exists docs_updated on public.docs (updated_at);

-- 3. Stamp every save with who and when.
create or replace function private.stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.rev := case when tg_op = 'UPDATE' then old.rev + 1 else 1 end;
  new.updated_at := clock_timestamp();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists docs_stamp on public.docs;
create trigger docs_stamp before insert or update on public.docs
  for each row execute function private.stamp();

-- 4. Every new login gets a staff row with no access. The very first one is the supervisor.
create or replace function private.new_staff() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.staff (id, email, role)
  values (new.id, new.email, case when exists (select 1 from public.staff) then 'none' else 'supervisor' end)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_new_user on auth.users;
create trigger on_new_user after insert on auth.users
  for each row execute function private.new_staff();

-- Logins made before this script was run.
insert into public.staff (id, email, role)
select u.id, u.email,
       case when not exists (select 1 from public.staff) and row_number() over (order by u.created_at) = 1
            then 'supervisor' else 'none' end
from auth.users u
on conflict (id) do nothing;

-- 5. The role of the person signed in.
create or replace function private.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select role from public.staff where id = auth.uid()), 'none')
$$;

-- 6. Merge new fields into a saved row, so two people saving at once do not wipe each other's entries.
create or replace function private.deep_merge(a jsonb, b jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb; r jsonb := a;
begin
  if jsonb_typeof(a) is distinct from 'object' or jsonb_typeof(b) is distinct from 'object' then return b; end if;
  for k, v in select * from jsonb_each(b) loop
    r := jsonb_set(r, array[k], case when a ? k then private.deep_merge(a -> k, v) else v end, true);
  end loop;
  return r;
end $$;

create or replace function public.doc_merge(p_path text, p_patch jsonb) returns setof public.docs
language sql security invoker set search_path = '' as $$
  update public.docs set data = private.deep_merge(data, p_patch) where path = p_path returning *
$$;

-- 7. Access rules. The database enforces these, whatever the web page does.
alter table public.staff enable row level security;
alter table public.docs  enable row level security;

drop policy if exists staff_read on public.staff;
create policy staff_read on public.staff for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists docs_read on public.docs;
create policy docs_read on public.docs for select to authenticated
  using ((select private.my_role()) in ('viewer','operator','supervisor'));

-- Operators: machines, running and stop records, attendance. Supervisors: also operator list and allocation.
drop policy if exists docs_add on public.docs;
create policy docs_add on public.docs for insert to authenticated
  with check ((select private.my_role()) = 'supervisor'
    or ((select private.my_role()) = 'operator' and split_part(path, '/', 1) in ('machines','weeks','attend')));

drop policy if exists docs_change on public.docs;
create policy docs_change on public.docs for update to authenticated
  using ((select private.my_role()) = 'supervisor'
    or ((select private.my_role()) = 'operator' and split_part(path, '/', 1) in ('machines','weeks','attend')))
  with check ((select private.my_role()) = 'supervisor'
    or ((select private.my_role()) = 'operator' and split_part(path, '/', 1) in ('machines','weeks','attend')));

-- 8. Permissions for signed-in people only. Nobody can delete through the app.
revoke all on public.staff, public.docs from anon, authenticated;
grant usage on schema public to authenticated;
grant select on public.staff to authenticated;
grant select, insert, update on public.docs to authenticated;
revoke all on function public.doc_merge(text, jsonb) from public, anon;
grant execute on function public.doc_merge(text, jsonb) to authenticated;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.my_role(), private.deep_merge(jsonb, jsonb) to authenticated;

-- 9. Live updates between screens.
do $$ begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'docs') then
    alter publication supabase_realtime add table public.docs;
  end if;
end $$;

select email, role from public.staff order by role desc;
