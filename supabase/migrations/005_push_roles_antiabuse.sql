-- =====================================================================
--  Alami – migration 005 (safe to re-run, keeps data)
--   1. Push: one browser can hold several roles (customer tab + barber tab + owner tab)
--      → unique per (endpoint, role) instead of per endpoint.
--   2. Anti-abuse: daily per-device / per-network counters and blocks for customer
--      withdrawals, barber switches and new bookings.
-- =====================================================================

-- 1) push_subscriptions: unique (endpoint, role)
alter table push_subscriptions drop constraint if exists push_subscriptions_endpoint_key;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'push_subscriptions_endpoint_role_key') then
    alter table push_subscriptions add constraint push_subscriptions_endpoint_role_key unique (endpoint, role);
  end if;
end $$;

-- 2) anti-abuse
create table if not exists client_action_log (
  id          bigint generated always as identity primary key,
  day         date not null default alami_today(),
  action      text not null check (action in ('take','cancel','switch')),
  device_id   text,
  net_hash    text,            -- HMAC of the client IP (never the raw IP)
  ticket_id   uuid,
  created_at  timestamptz not null default now()
);
create index if not exists client_action_device_idx on client_action_log(day, device_id);
create index if not exists client_action_net_idx    on client_action_log(day, net_hash);

create table if not exists client_blocks (
  id          bigint generated always as identity primary key,
  day         date not null default alami_today(),
  scope       text not null check (scope in ('device','network')),
  key         text not null,
  reason      text,
  created_at  timestamptz not null default now(),
  unique (day, scope, key)
);

alter table client_action_log enable row level security;
alter table client_blocks     enable row level security;
grant all on client_action_log, client_blocks to service_role;
grant usage, select on all sequences in schema public to service_role;

-- housekeeping: keep 30 days of logs
delete from client_action_log where day < alami_today() - 30;
delete from client_blocks     where day < alami_today() - 30;

notify pgrst, 'reload schema';
