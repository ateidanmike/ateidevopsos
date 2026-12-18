-- =====================================================================
-- Atei Devops OS — Supabase schema
-- Run this whole file once in Supabase: SQL Editor → New query → Run.
-- It's safe to run again; it skips what already exists.
-- =====================================================================

-- ---------- 1. Records: every item in the OS (clients, tasks, posts, invoices…)
create table if not exists public.records (
  collection  text        not null,
  id          text        not null,
  data        jsonb       not null default '{}'::jsonb,
  -- Pulled out of data so the access rules below can check them quickly
  client      text generated always as (
                case when collection = 'clients' then data->>'name' else data->>'client' end
              ) stored,
  owner       text generated always as (data->>'owner') stored,
  updated_at  timestamptz not null default now(),
  updated_by  uuid                 default auth.uid(),
  primary key (collection, id)
);
create index if not exists records_collection_idx on public.records (collection);
create index if not exists records_client_idx     on public.records (client);

-- Keep updated_at / updated_by correct on every write
create or replace function public.touch_record() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists records_touch on public.records;
create trigger records_touch before insert or update on public.records
  for each row execute function public.touch_record();

-- ---------- 2. Members: links each login to a person on the Team page
create table if not exists public.members (
  user_id     uuid primary key references auth.users on delete cascade,
  email       text,
  is_admin    boolean     not null default false,
  tid         text,                      -- id of their entry on the Team page
  created_at  timestamptz not null default now()
);

-- Every new sign-up gets a members row automatically (no access until linked)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.members (user_id, email) values (new.id, new.email)
  on conflict (user_id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- 3. Helper functions used by the access rules
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from members where user_id = auth.uid()), false)
$$;

-- The Team-page entry (name, role, clients) of the person signed in, or null
create or replace function public.my_team() returns jsonb
language sql stable security definer set search_path = public as $$
  select r.data from members m
  join records r on r.collection = 'team' and r.id = m.tid
  where m.user_id = auth.uid()
$$;

-- Can the signed-in person SEE this record?
create or replace function public.can_see(col text, cl text, own text, upd uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.is_admin() then true
    when public.my_team() is null then false                       -- not linked yet
    when col = 'notes' then own = public.my_team()->>'name' or upd = auth.uid()
    when col in ('invoices','costs','settings') then false         -- money: admin only
    when col in ('team','rates','claims') then true                -- everyone on the team
    when col = 'time' then upd = auth.uid()                        -- own time entries
    when coalesce(public.my_team()->'clients', '[]'::jsonb) ? coalesce(cl, '') then true
    when own is not null and own = public.my_team()->>'name' then true
    when upd = auth.uid() then true                                -- things they created
    when cl is null and col not in ('tasks','projects','reviews','clients') then true
    else false
  end
$$;

-- Can the signed-in person CREATE or CHANGE this record?
create or replace function public.can_write(col text, cl text, own text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.is_admin() then true
    when public.my_team() is null then false
    when col in ('invoices','costs','settings','team','rates','claims') then false
    when col = 'clients' then coalesce(public.my_team()->'clients', '[]'::jsonb) ? coalesce(cl, '')  -- edit their own clients only
    when col in ('proposals','time') then true
    when cl is null then true
    when coalesce(public.my_team()->'clients', '[]'::jsonb) ? cl then true
    when own is not null and own = public.my_team()->>'name' then true
    else false
  end
$$;

-- ---------- Let signed-in users reach the tables through the API
-- (needed when "Grant API access to new tables automatically" is off)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.records to authenticated;
grant select, update on public.members to authenticated;
grant execute on function public.is_admin(), public.my_team(), public.can_see(text,text,text,uuid), public.can_write(text,text,text) to authenticated;

-- ---------- 4. Row level security
alter table public.records enable row level security;
alter table public.members enable row level security;

drop policy if exists records_select on public.records;
drop policy if exists records_insert on public.records;
drop policy if exists records_update on public.records;
drop policy if exists records_delete on public.records;
create policy records_select on public.records for select to authenticated
  using (public.can_see(collection, client, owner, updated_by));
create policy records_insert on public.records for insert to authenticated
  with check (public.can_write(collection, client, owner));
create policy records_update on public.records for update to authenticated
  using (public.can_see(collection, client, owner, updated_by))
  with check (public.can_write(collection, client, owner));
create policy records_delete on public.records for delete to authenticated
  using (public.can_write(collection, client, owner) and (collection <> 'clients' or public.is_admin()));

drop policy if exists members_select on public.members;
drop policy if exists members_update on public.members;
create policy members_select on public.members for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy members_update on public.members for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- 5. Live updates
alter table public.records replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.records;
exception when duplicate_object then null; end $$;

-- ---------- 6. File storage for b-roll and video edits
insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do nothing;

drop policy if exists media_read   on storage.objects;
drop policy if exists media_insert on storage.objects;
drop policy if exists media_delete on storage.objects;
create policy media_read   on storage.objects for select to authenticated using (bucket_id = 'media');
create policy media_insert on storage.objects for insert to authenticated with check (bucket_id = 'media');
create policy media_delete on storage.objects for delete to authenticated using (bucket_id = 'media' and (owner = auth.uid() or public.is_admin()));

-- ---------- 7. Client approval links
create table if not exists public.approvals (
  token       text primary key,
  collection  text not null,
  item_id     text not null,
  client      text,
  title       text,
  payload     jsonb not null default '{}'::jsonb,
  status      text not null default 'pending',   -- pending | approved | changes
  comment     text,
  decided_at  timestamptz,
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid()
);
create index if not exists approvals_item_idx on public.approvals (collection, item_id);

alter table public.approvals enable row level security;
grant select, insert, update, delete on public.approvals to authenticated;

drop policy if exists approvals_team on public.approvals;
create policy approvals_team on public.approvals for all to authenticated
  using (public.is_admin() or public.my_team() is not null)
  with check (public.is_admin() or public.my_team() is not null);

-- What the client sees (by token only)
create or replace function public.get_approval(t text) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(a) - 'created_by' from approvals a where a.token = t
$$;

-- The client's answer (only once, only approve or changes)
create or replace function public.decide_approval(t text, d text, c text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if d not in ('approved','changes') then raise exception 'Invalid decision'; end if;
  update approvals set status = d, comment = left(coalesce(c, ''), 2000), decided_at = now()
   where token = t and status = 'pending';
  return (select to_jsonb(a) - 'created_by' from approvals a where a.token = t);
end $$;

revoke all on function public.get_approval(text) from public;
revoke all on function public.decide_approval(text, text, text) from public;
grant execute on function public.get_approval(text) to anon, authenticated;
grant execute on function public.decide_approval(text, text, text) to anon, authenticated;

-- =====================================================================
-- AFTER you have signed up in the app with your own email, run this once
-- (replace the email) to make yourself super admin:
--
--   update public.members set is_admin = true where email = 'danmikeatei952@gmail.com';
-- =====================================================================
