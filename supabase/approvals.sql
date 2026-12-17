-- =====================================================================
-- Atei Devops OS — client approval links
-- Run once in Supabase (Explorer / SQL editor). Safe to run again.
-- Clients open a link like /approve.html?t=TOKEN, see the work, and approve
-- or ask for changes. They need no login; the token is the key.
-- =====================================================================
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
