-- =====================================================================
--  Alami – migration 004: barber-chosen grace period + automatic expiry
--  Safe to re-run, keeps data.  Supabase → SQL Editor → paste → Run
-- =====================================================================

-- Barber's chosen waiting time for a called client (minutes)
alter table barbers add column if not exists grace_minutes int not null default 10;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'barbers_grace_minutes_check') then
    alter table barbers add constraint barbers_grace_minutes_check check (grace_minutes between 1 and 60);
  end if;
end $$;

-- Grace copied onto the ticket when it is called (the clock of that call never changes)
alter table queue_tickets add column if not exists grace_minutes int;

-- Expire every called ticket whose grace is over → status no_show (frees the number,
-- clears it from the barber's queue and releases the customer's lock).
-- Returns the expired tickets so the app can notify / recalc.
create or replace function alami_expire_grace()
returns table (id uuid, barber_id uuid, ticket_code text, queue_number int)
language sql security definer set search_path = public as $$
  update queue_tickets q
     set status = 'no_show', cancelled_at = now()
   where q.status = 'called'
     and q.called_at is not null
     and q.called_at + make_interval(mins => coalesce(q.grace_minutes, 10)) <= now()
  returning q.id, q.barber_id, q.ticket_code, q.queue_number;
$$;
revoke execute on function alami_expire_grace() from public, anon, authenticated;
grant  execute on function alami_expire_grace() to service_role;

-- Run it every minute inside the database (pg_cron), so expiry happens even when
-- nobody has the app open. Skipped quietly if pg_cron is not available on the plan;
-- the app also expires tickets on every queue read / booking.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'alami-expire-grace';
  perform cron.schedule('alami-expire-grace', '* * * * *', 'select public.alami_expire_grace()');
exception when others then
  raise notice 'pg_cron not available (%): expiry will run from the app only', sqlerrm;
end $$;

notify pgrst, 'reload schema';
