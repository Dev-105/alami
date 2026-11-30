-- =====================================================================
--  Alami – migration 003: Web Push notifications (safe to re-run, keeps data)
--  Supabase → SQL Editor → paste → Run
-- =====================================================================

-- One row per browser/device push subscription
create table if not exists push_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  endpoint      text not null unique,
  p256dh        text not null,
  auth          text not null,
  role          text not null check (role in ('customer','barber','owner')),
  barber_id     uuid references barbers(id) on delete cascade,
  ticket_id     uuid references queue_tickets(id) on delete set null,
  device_id     text,
  lang          text not null default 'darja' check (lang in ('darja','ar')),
  failed_count  int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists push_subs_barber_idx on push_subscriptions(barber_id) where role = 'barber';
create index if not exists push_subs_ticket_idx on push_subscriptions(ticket_id) where role = 'customer';
create index if not exists push_subs_role_idx   on push_subscriptions(role);

-- Anti-duplicate: each event (e.g. "called:<ticket>:<time>") is sent at most once
create table if not exists notification_log (
  event_key   text primary key,
  created_at  timestamptz not null default now()
);
create index if not exists notification_log_created_idx on notification_log(created_at);

alter table push_subscriptions enable row level security;
alter table notification_log   enable row level security;
grant all on push_subscriptions, notification_log to service_role;

notify pgrst, 'reload schema';
