-- =====================================================================
-- Atei Devops OS — notifications + morning digest
-- Run once in Supabase: SQL Editor → New query → paste → Run.
-- Before running, replace PASTE-YOUR-CRON-SECRET (near the bottom)
-- with the same secret you saved as CRON_SECRET.
-- Safe to run again.
-- =====================================================================

-- 1. Notifications are private: each person sees only their own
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

-- 2. When a client approves or asks for changes, tell Danmike and whoever owns the work
create or replace function public.notify_approval() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  txt   text;
  lnk   text;
  who   text;
  people text[] := array['Danmike'];
begin
  if new.status = old.status or new.status = 'pending' then return new; end if;

  txt := coalesce(nullif(new.client, ''), 'A client') ||
         case when new.status = 'approved' then ' approved "' else ' asked for changes on "' end ||
         coalesce(nullif(new.title, ''), 'their content') || '"' ||
         case when new.status = 'changes' and coalesce(new.comment, '') <> ''
              then ': ' || left(new.comment, 160) else '' end;
  lnk := case new.collection when 'reviews' then '#editor' when 'carousels' then '#carousels' else '#scripts' end;

  -- the work's owner, if any
  select r.data->>'owner' into who from records r
   where r.collection = new.collection and r.id = new.item_id;
  if who is not null and who <> '' and not who = any(people) then people := people || who; end if;

  -- whoever made the approval link
  select t.data->>'name' into who from members m
    join records t on t.collection = 'team' and t.id = m.tid
   where m.user_id = new.created_by;
  if who is not null and who <> '' and not who = any(people) then people := people || who; end if;

  foreach who in array people loop
    insert into records (collection, id, data) values (
      'notes', gen_random_uuid()::text,
      jsonb_build_object('to', who, 'owner', who, 'text', txt, 'link', lnk,
        'kind', 'approval', 'read', false,
        'created', (extract(epoch from now()) * 1000)::bigint,
        'updated', (extract(epoch from now()) * 1000)::bigint));
  end loop;
  return new;
end $$;

drop trigger if exists approvals_notify on public.approvals;
create trigger approvals_notify after update on public.approvals
  for each row execute function public.notify_approval();

-- 3. Run the "notify" function every 5 minutes (sends emails, and the 8am digest)
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('atei-notify') where exists (select 1 from cron.job where jobname = 'atei-notify');
select cron.schedule('atei-notify', '*/5 * * * *', $$
  select net.http_post(
    url     := 'https://odmjjlajnuplkrwtctrg.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', 'PASTE-YOUR-CRON-SECRET'),
    body    := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
$$);
