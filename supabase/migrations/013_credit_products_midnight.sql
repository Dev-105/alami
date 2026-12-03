-- =====================================================================
--  Alami – migration 013
--   · the shop day starts at 00:00 again (no 08:00 business-day offset)
--   · credit ("نوار"): a completed service the customer will pay later
--   · products wallet: barber sells products (+) / buys stock (−), kept apart
--     from shop expenses
--  Safe to re-run, keeps data.  Supabase → SQL Editor → paste → Run
-- =====================================================================

-- 1. day boundary = 00:00 (same fixed UTC offset as the app, +00:00)
create or replace function alami_today() returns date
language sql stable as $$
  select ((now() at time zone 'UTC') + interval '0 minutes')::date
$$;

-- 2. credit on transactions (not collected until settled)
alter table transactions add column if not exists is_credit          boolean not null default false;
alter table transactions add column if not exists credit_phone       text;
alter table transactions add column if not exists credit_settled_at  timestamptz;
alter table transactions add column if not exists credit_settled_by  text;
create index if not exists transactions_open_credit_idx on transactions(branch_id, barber_id) where is_credit and credit_settled_at is null;

-- 3. products wallet: sales add, purchases withdraw (independent of shop expenses)
create table if not exists product_moves (
  id             uuid primary key default gen_random_uuid(),
  branch_id      uuid not null references branches(id) on delete cascade,
  barber_id      uuid references barbers(id) on delete set null,
  kind           text not null check (kind in ('sale','purchase')),
  product_name   text not null,
  amount         numeric(10,2) not null check (amount > 0),
  note           text,
  created_by     text not null default 'barber',
  business_date  date not null default alami_today(),
  created_at     timestamptz not null default now()
);
create index if not exists product_moves_branch_idx on product_moves(branch_id, created_at desc);

alter table product_moves enable row level security;
grant all privileges on product_moves to service_role;

notify pgrst, 'reload schema';
