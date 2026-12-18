-- =====================================================================
-- Atei Devops OS — let team members update the clients assigned to them
-- Run once: Supabase → SQL Editor → New query → paste → Run. Safe to run again.
-- Members can edit details of their assigned clients and teach the brain.
-- Only the super admin can add, rename or delete clients.
-- =====================================================================
create or replace function public.can_write(col text, cl text, own text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.is_admin() then true
    when public.my_team() is null then false
    when col in ('invoices','costs','settings','team','rates','claims') then false
    when col = 'clients' then coalesce(public.my_team()->'clients', '[]'::jsonb) ? coalesce(cl, '')
    when col in ('proposals','time') then true
    when cl is null then true
    when coalesce(public.my_team()->'clients', '[]'::jsonb) ? cl then true
    when own is not null and own = public.my_team()->>'name' then true
    else false
  end
$$;

drop policy if exists records_delete on public.records;
create policy records_delete on public.records for delete to authenticated
  using (public.can_write(collection, client, owner) and (collection <> 'clients' or public.is_admin()));
