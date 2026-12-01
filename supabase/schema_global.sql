-- =====================================================================
--  Alami (النوبة) – CONSOLIDATED GLOBAL SCHEMA  (single file, final state)
--
--  = schema.sql + grants.sql + migrations 002, 003, 004, 005, 006, 007, 008, written
--    directly as the FINAL structure (not replayed patches). Running this one
--    file on a fresh Supabase database gives the complete, up-to-date schema,
--    business functions, security, scheduled expiry job and demo data.
--
--  HOW TO RUN:  Supabase Dashboard → SQL Editor → New query → paste → Run.
--
--  ⚠ DESTRUCTIVE: it DROPS every Alami table and recreates it with the demo
--    seed. For an existing database whose data you want to keep, apply the
--    individual files in supabase/migrations/ instead (they are kept for history).
--
--  Security model: RLS is enabled on every table with NO policies → the public
--  anon / publishable key can read or write nothing. The Next.js server uses the
--  secret (service_role) key and enforces barber / owner / customer rules itself.
--
--  Contents
--    0. Extensions & helpers        5. Business functions
--    1. Clean re-run (drops)        6. Grants
--    2. Tables                      7. Scheduled job (pg_cron)
--    3. Indexes                     8. Seed data (demo)
--    4. Row Level Security          9. API schema reload
-- =====================================================================


-- =====================================================================
-- 0. EXTENSIONS & HELPERS
-- =====================================================================
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- Local "today" for the shop (Morocco)
-- Shop "today" with the SAME fixed UTC offset as the app (alamiConfig.utcOffset, default +00:00).
-- Change the interval if you change NEXT_PUBLIC_ALAMI_UTC_OFFSET (e.g. '60 minutes' for +01:00).
create or replace function alami_today() returns date
language sql stable as $$
  select ((now() at time zone 'UTC') + interval '0 minutes')::date
$$;


-- =====================================================================
-- 1. CLEAN RE-RUN  (children first)
-- =====================================================================
drop table if exists daily_exports             cascade;
drop table if exists client_blocks             cascade;
drop table if exists client_action_log         cascade;
drop table if exists notification_log          cascade;
drop table if exists push_subscriptions        cascade;
drop table if exists barber_bonus_pools        cascade;
drop table if exists barber_bonus_rules        cascade;
drop table if exists monthly_archive_summaries cascade;
drop table if exists wallet_adjustments        cascade;
drop table if exists shop_expenses             cascade;
drop table if exists transaction_price_logs    cascade;
drop table if exists transactions              cascade;
drop table if exists queue_tickets             cascade;
drop table if exists barber_days_off           cascade;
drop table if exists barber_schedule_rules     cascade;
drop table if exists special_offers            cascade;
drop table if exists service_bubbles           cascade;
drop table if exists barbers                   cascade;
drop table if exists branches                  cascade;


-- =====================================================================
-- 2. TABLES  (dependency order)
-- =====================================================================

-- branches ------------------------------------------------------------
create table branches (
  id                        uuid primary key default gen_random_uuid(),
  name                      text not null,
  slug                      text not null unique check (slug ~ '^[a-z0-9-]+$'),
  address                   text,
  location_url              text,
  phone                     text,
  open_time                 time not null default '09:00',
  close_time                time not null default '21:00',
  default_slot_minutes      int  not null default 35 check (default_slot_minutes between 10 and 120),
  next_day_booking_enabled  boolean not null default true,
  is_active                 boolean not null default true,
  created_at                timestamptz not null default now(),
  check (close_time > open_time)
);

-- barbers -------------------------------------------------------------
create table barbers (
  id                      uuid primary key default gen_random_uuid(),
  branch_id               uuid not null references branches(id) on delete cascade,
  display_name            text not null,
  chair_number            int  not null default 1,
  barber_qr_code          text not null unique default encode(extensions.gen_random_bytes(12), 'hex'), -- owner scans → wallet
  login_token             text unique default encode(extensions.gen_random_bytes(16), 'hex'),          -- barber quick-login QR
  session_version         int  not null default 1,      -- bump → every device of this barber is logged out
  pin_hash                text not null,
  commission_rate         numeric(5,2) not null default 50 check (commission_rate between 0 and 100),
  chair_status            text not null default 'available'
                          check (chair_status in ('available','on_break','closed')),
  is_present_today        boolean not null default true,
  is_active               boolean not null default true,   -- false = deleted (soft)
  is_frozen               boolean not null default false,  -- frozen by owner
  wallet_balance          numeric(12,2) not null default 0, -- negative = ناقص
  saved_rollover_balance  numeric(12,2) not null default 0, -- ترحيل / ادخار
  grace_minutes           int  not null default 10 check (grace_minutes between 1 and 60), -- barber-chosen waiting time
  created_at              timestamptz not null default now()
);

-- service_bubbles (emoji column holds a Bootstrap icon name) -----------
create table service_bubbles (
  id                uuid primary key default gen_random_uuid(),
  branch_id         uuid not null references branches(id) on delete cascade,
  name_darja        text not null,
  name_ar           text not null,
  emoji             text default 'scissors',
  duration_minutes  int not null default 30 check (duration_minutes between 1 and 240),
  price             numeric(10,2) not null default 0 check (price >= 0),
  sort_order        int not null default 0,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now()
);

-- special_offers  (days_of_week: 0=Sunday … 6=Saturday, null = every day)
create table special_offers (
  id                    uuid primary key default gen_random_uuid(),
  branch_id             uuid not null references branches(id) on delete cascade,
  title_darja           text not null,
  title_ar              text not null,
  description_darja     text,
  description_ar        text,
  days_of_week          int[],
  start_time            time,
  end_time              time,
  price                 numeric(10,2) not null check (price >= 0),
  duration_minutes      int not null default 45,
  included_service_ids  uuid[] not null default '{}',
  valid_from            date,
  valid_to              date,
  is_active             boolean not null default true,
  show_to_clients       boolean not null default true,
  created_at            timestamptz not null default now()
);

-- barber_schedule_rules  ('break' = start..end, 'away_until_close' = start..closing)
create table barber_schedule_rules (
  id              uuid primary key default gen_random_uuid(),
  barber_id       uuid not null references barbers(id) on delete cascade,
  kind            text not null check (kind in ('break','away_until_close')),
  label           text not null default 'custom'
                  check (label in ('morning','lunch','evening','custom','away')),
  start_time      time not null,
  end_time        time,
  days_of_week    int[],
  effective_from  date not null default alami_today(),
  effective_to    date,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  check (kind = 'away_until_close' or (end_time is not null and end_time > start_time))
);

-- barber_days_off -----------------------------------------------------
create table barber_days_off (
  id          uuid primary key default gen_random_uuid(),
  barber_id   uuid not null references barbers(id) on delete cascade,
  start_date  date not null,
  end_date    date not null,
  reason      text,
  created_at  timestamptz not null default now(),
  check (end_date >= start_date)
);

-- queue_tickets -------------------------------------------------------
create table queue_tickets (
  id                    uuid primary key default gen_random_uuid(),
  branch_id             uuid not null references branches(id) on delete cascade,
  barber_id             uuid not null references barbers(id) on delete cascade,
  ticket_code           text not null unique,
  queue_number          int  not null,
  service_date          date not null default alami_today(),
  client_name           text not null,
  client_phone          text,
  device_id             text,               -- one active ticket per client device
  is_walk_in            boolean not null default false,
  is_booking            boolean not null default false,
  requested_slot_at     timestamptz,
  sort_at               timestamptz not null default now(),
  service_ids           uuid[] not null default '{}',
  offer_id              uuid references special_offers(id) on delete set null,
  duration_minutes      int not null default 35,
  expected_price        numeric(10,2) not null default 0,
  status                text not null default 'waiting'
                        check (status in ('waiting','called','in_service','done','cancelled','no_show')),
  base_estimated_at     timestamptz,        -- original approximate time (fixed at creation)
  current_estimated_at  timestamptz,        -- live estimate (recomputed)
  early_possible_at     timestamptz,        -- if the client ahead cancels / is removed
  grace_minutes         int,                -- grace frozen when the ticket is called
  called_at             timestamptz,
  started_at            timestamptz,
  finished_at           timestamptz,
  cancelled_at          timestamptz,
  created_at            timestamptz not null default now()
);

-- transactions --------------------------------------------------------
create table transactions (
  id                  uuid primary key default gen_random_uuid(),
  branch_id           uuid not null references branches(id) on delete cascade,
  barber_id           uuid not null references barbers(id) on delete cascade,
  ticket_id           uuid references queue_tickets(id) on delete set null,
  client_name         text,
  service_ids         uuid[] not null default '{}',
  offer_id            uuid references special_offers(id) on delete set null,
  description         text,
  expected_price      numeric(10,2) not null default 0,
  final_price         numeric(10,2) not null check (final_price >= 0),
  commission_rate     numeric(5,2) not null,
  commission_amount   numeric(10,2) not null,
  shop_share_amount   numeric(10,2) not null,
  baksheesh_amount    numeric(10,2) not null default 0 check (baksheesh_amount >= 0),
  bonus_amount        numeric(10,2) not null default 0,   -- hidden owner bonus folded into the payout
  discrepancy_type    text not null default 'none' check (discrepancy_type in ('none','decrease','increase')),
  discrepancy_reason  text,
  business_date       date not null default alami_today(),
  created_at          timestamptz not null default now()
);

-- transaction_price_logs ----------------------------------------------
create table transaction_price_logs (
  id              uuid primary key default gen_random_uuid(),
  transaction_id  uuid not null references transactions(id) on delete cascade,
  branch_id       uuid not null references branches(id) on delete cascade,
  barber_id       uuid not null references barbers(id) on delete cascade,
  old_price       numeric(10,2) not null,
  new_price       numeric(10,2) not null,
  old_baksheesh   numeric(10,2) not null default 0,
  new_baksheesh   numeric(10,2) not null default 0,
  reason          text,
  edited_by       text not null,
  business_date   date not null default alami_today(),
  created_at      timestamptz not null default now()
);

-- shop_expenses (شريتي من زنقة + bills: rent / water / electricity / internet)
create table shop_expenses (
  id             uuid primary key default gen_random_uuid(),
  branch_id      uuid not null references branches(id) on delete cascade,
  barber_id      uuid references barbers(id) on delete set null,
  description    text not null,
  category       text not null default 'supplies',
  amount         numeric(10,2) not null check (amount > 0),
  paid_by        text not null default 'shop_cash' check (paid_by in ('shop_cash','barber_pocket','owner')),
  reimbursed     boolean not null default false,
  reimbursed_at  timestamptz,
  created_by     text not null default 'owner',     -- 'owner' | 'barber' (who entered it)
  deleted_at     timestamptz,                       -- soft delete: kept for the log, never counted
  expense_date   date not null default alami_today(),
  created_at     timestamptz not null default now()
);

-- wallet_adjustments  (ledger; amount = signed effect on wallet_balance)
create table wallet_adjustments (
  id              uuid primary key default gen_random_uuid(),
  barber_id       uuid not null references barbers(id) on delete cascade,
  branch_id       uuid not null references branches(id) on delete cascade,
  type            text not null check (type in (
                    'commission','price_edit','deduction','full_payout','partial_payout',
                    'rollover_save','rollover_release','bonus','reimbursement')),
  amount          numeric(12,2) not null,
  savings_delta   numeric(12,2) not null default 0,
  balance_after   numeric(12,2) not null,
  reason          text,
  note            text,
  transaction_id  uuid references transactions(id) on delete set null,
  created_by      text not null default 'system',
  business_date   date not null default alami_today(),
  created_at      timestamptz not null default now()
);

-- monthly_archive_summaries (kept forever → annual income survives resets)
create table monthly_archive_summaries (
  id                  uuid primary key default gen_random_uuid(),
  branch_id           uuid not null references branches(id) on delete cascade,
  year                int not null,
  month               int not null check (month between 1 and 12),
  transactions_count  int not null default 0,
  total_revenue       numeric(14,2) not null default 0,
  total_commission    numeric(14,2) not null default 0,
  total_shop_share    numeric(14,2) not null default 0,
  total_baksheesh     numeric(14,2) not null default 0,
  total_bonus         numeric(14,2) not null default 0,
  total_expenses      numeric(14,2) not null default 0,
  net_profit          numeric(14,2) not null default 0,
  barber_breakdown    jsonb not null default '[]',
  archived_at         timestamptz not null default now(),
  unique (branch_id, year, month)
);

-- hidden bonus: recurring daily rule per barber -------------------------
create table barber_bonus_rules (
  barber_id   uuid primary key references barbers(id) on delete cascade,
  min_amount  numeric(10,2) not null default 0 check (min_amount >= 0),
  max_amount  numeric(10,2) not null default 0,
  is_active   boolean not null default true,
  updated_at  timestamptz not null default now(),
  check (max_amount >= min_amount)
);

-- hidden bonus: one pool per barber per day (rule and/or owner top-ups) --
create table barber_bonus_pools (
  id                  uuid primary key default gen_random_uuid(),
  barber_id           uuid not null references barbers(id) on delete cascade,
  branch_id           uuid not null references branches(id) on delete cascade,
  pool_date           date not null default alami_today(),
  total_amount        numeric(10,2) not null default 0 check (total_amount >= 0),
  distributed_amount  numeric(10,2) not null default 0,
  created_at          timestamptz not null default now(),
  unique (barber_id, pool_date)
);

-- Web Push: one row per (browser endpoint, role) ------------------------
create table push_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  endpoint      text not null,
  p256dh        text not null,
  auth          text not null,
  role          text not null check (role in ('customer','barber','owner')),
  barber_id     uuid references barbers(id) on delete cascade,
  ticket_id     uuid references queue_tickets(id) on delete set null,
  device_id     text,
  lang          text not null default 'darja' check (lang in ('darja','ar')),
  failed_count  int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint push_subscriptions_endpoint_role_key unique (endpoint, role)
);

-- Web Push anti-duplicate: each event key is sent at most once ----------
create table notification_log (
  event_key   text primary key,
  created_at  timestamptz not null default now()
);

-- Customer anti-abuse: daily counters + blocks (device / network) -------
create table client_action_log (
  id          bigint generated always as identity primary key,
  day         date not null default alami_today(),
  action      text not null check (action in ('take','cancel','switch')),
  device_id   text,
  net_hash    text,            -- HMAC of the client IP (never the raw IP)
  ticket_id   uuid,
  created_at  timestamptz not null default now()
);

create table client_blocks (
  id          bigint generated always as identity primary key,
  day         date not null default alami_today(),
  scope       text not null check (scope in ('device','network')),
  key         text not null,
  reason      text,
  created_at  timestamptz not null default now(),
  unique (day, scope, key)
);

-- Daily Excel export tracking (backlog reminder) -----------------------
create table daily_exports (
  id           bigint generated always as identity primary key,
  day          date not null,
  branch_key   text not null default 'all',   -- 'all' or a branch id
  file_name    text,
  exported_at  timestamptz not null default now(),
  times        int not null default 1,
  unique (day, branch_key)
);


-- =====================================================================
-- 3. INDEXES
-- =====================================================================
create index barbers_branch_idx           on barbers(branch_id);
create index service_bubbles_branch_idx   on service_bubbles(branch_id);
create index special_offers_branch_idx    on special_offers(branch_id);
create index schedule_rules_barber_idx    on barber_schedule_rules(barber_id);
create index days_off_barber_idx          on barber_days_off(barber_id, start_date, end_date);
create index tickets_barber_day_idx       on queue_tickets(barber_id, service_date, status);
create index tickets_branch_day_idx       on queue_tickets(branch_id, service_date);
create index tickets_device_active_idx    on queue_tickets(device_id) where status in ('waiting','called','in_service');
create index transactions_branch_date_idx on transactions(branch_id, business_date);
create index transactions_barber_date_idx on transactions(barber_id, business_date);
create index price_logs_branch_idx        on transaction_price_logs(branch_id, created_at desc);
create index expenses_branch_date_idx     on shop_expenses(branch_id, expense_date);
create index wallet_adj_barber_idx        on wallet_adjustments(barber_id, business_date);
create index push_subs_barber_idx         on push_subscriptions(barber_id) where role = 'barber';
create index push_subs_ticket_idx         on push_subscriptions(ticket_id) where role = 'customer';
create index push_subs_role_idx           on push_subscriptions(role);
create index notification_log_created_idx on notification_log(created_at);
create index client_action_device_idx     on client_action_log(day, device_id);
create index client_action_net_idx        on client_action_log(day, net_hash);
create index daily_exports_day_idx        on daily_exports(day);


-- =====================================================================
-- 4. ROW LEVEL SECURITY  (enabled, no policies → anon/authenticated denied)
-- =====================================================================
alter table branches                  enable row level security;
alter table barbers                   enable row level security;
alter table service_bubbles           enable row level security;
alter table special_offers            enable row level security;
alter table barber_schedule_rules     enable row level security;
alter table barber_days_off           enable row level security;
alter table queue_tickets             enable row level security;
alter table transactions              enable row level security;
alter table transaction_price_logs    enable row level security;
alter table shop_expenses             enable row level security;
alter table wallet_adjustments        enable row level security;
alter table monthly_archive_summaries enable row level security;
alter table barber_bonus_rules        enable row level security;
alter table barber_bonus_pools        enable row level security;
alter table push_subscriptions        enable row level security;
alter table notification_log          enable row level security;
alter table client_action_log         enable row level security;
alter table client_blocks             enable row level security;
alter table daily_exports             enable row level security;


-- =====================================================================
-- 5. BUSINESS FUNCTIONS  (final versions; all security definer, server-only)
-- =====================================================================

-- Barber PIN ------------------------------------------------------------
create or replace function verify_barber_pin(p_barber_id uuid, p_pin text)
returns boolean language sql security definer set search_path = public, extensions as $$
  select exists (
    select 1 from barbers
    where id = p_barber_id and is_active and not is_frozen
      and pin_hash = extensions.crypt(p_pin, pin_hash)
  );
$$;

create or replace function set_barber_pin(p_barber_id uuid, p_pin text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_pin is null or length(p_pin) < 4 then raise exception 'PIN_TOO_SHORT'; end if;
  update barbers set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf')) where id = p_barber_id;
end $$;

-- Hidden bonus: today's pool for a barber (created from the rule if needed), locked
create or replace function _bonus_pool_for(p_barber_id uuid, p_branch_id uuid, p_date date)
returns barber_bonus_pools language plpgsql security definer set search_path = public as $$
declare
  pool barber_bonus_pools;
  rule barber_bonus_rules;
begin
  select * into pool from barber_bonus_pools where barber_id = p_barber_id and pool_date = p_date for update;
  if found then return pool; end if;
  select * into rule from barber_bonus_rules where barber_id = p_barber_id and is_active;
  if not found or rule.max_amount <= 0 then return null; end if;
  insert into barber_bonus_pools (barber_id, branch_id, pool_date, total_amount)
  values (p_barber_id, p_branch_id, p_date,
          round(rule.min_amount + random() * (rule.max_amount - rule.min_amount)))
  on conflict (barber_id, pool_date) do nothing;
  select * into pool from barber_bonus_pools where barber_id = p_barber_id and pool_date = p_date for update;
  return pool;
end $$;

-- Complete a ticket → transaction + commission + hidden random bonus share + wallet credit
create or replace function complete_ticket(
  p_ticket_id     uuid,
  p_service_ids   uuid[],
  p_offer_id      uuid,
  p_description   text,
  p_expected      numeric,
  p_final         numeric,
  p_baksheesh     numeric,
  p_reason        text,
  p_tip_to_wallet boolean default true
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  t       queue_tickets;
  b       barbers;
  pool    barber_bonus_pools;
  v_comm  numeric;
  v_tip   numeric := coalesce(p_baksheesh, 0);
  v_bonus numeric := 0;
  v_rem   numeric;
  v_left  int;
  v_type  text;
  v_tx    uuid;
  v_bal   numeric;
  v_cred  numeric;
begin
  select * into t from queue_tickets where id = p_ticket_id for update;
  if not found then raise exception 'TICKET_NOT_FOUND'; end if;
  if t.status not in ('waiting','called','in_service') then raise exception 'TICKET_NOT_ACTIVE'; end if;
  if p_final is null or p_final < 0 or v_tip < 0 then raise exception 'INVALID_AMOUNT'; end if;

  v_type := case when p_final < p_expected then 'decrease'
                 when p_final > p_expected then 'increase' else 'none' end;
  if v_type = 'decrease' and coalesce(btrim(p_reason), '') = '' then
    raise exception 'REASON_REQUIRED';
  end if;

  select * into b from barbers where id = t.barber_id for update;
  v_comm := round(p_final * b.commission_rate / 100, 2);

  -- Hidden bonus: random share of today's pool; the last client of the queue gets the rest.
  pool := _bonus_pool_for(b.id, b.branch_id, t.service_date);
  if pool.id is not null then
    v_rem := pool.total_amount - pool.distributed_amount;
    if v_rem > 0 then
      select count(*) into v_left from queue_tickets
       where barber_id = b.id and service_date = t.service_date
         and status in ('waiting','called','in_service') and id <> t.id;
      if v_left = 0 then
        v_bonus := v_rem;
      else
        v_bonus := least(v_rem, round((random() * v_rem * 0.6)::numeric, 0));
      end if;
      update barber_bonus_pools set distributed_amount = distributed_amount + v_bonus where id = pool.id;
    end if;
  end if;

  insert into transactions (branch_id, barber_id, ticket_id, client_name, service_ids, offer_id, description,
    expected_price, final_price, commission_rate, commission_amount, shop_share_amount,
    baksheesh_amount, bonus_amount, discrepancy_type, discrepancy_reason)
  values (t.branch_id, t.barber_id, t.id, t.client_name, coalesce(p_service_ids, '{}'), p_offer_id, p_description,
    p_expected, p_final, b.commission_rate, v_comm, p_final - v_comm,
    v_tip, v_bonus, v_type, nullif(btrim(coalesce(p_reason, '')), ''))
  returning id into v_tx;

  update queue_tickets
     set status = 'done', finished_at = now(), started_at = coalesce(started_at, now())
   where id = t.id;

  v_cred := v_comm + v_bonus + case when p_tip_to_wallet then v_tip else 0 end;
  v_bal  := b.wallet_balance + v_cred;
  update barbers set wallet_balance = v_bal where id = b.id;

  insert into wallet_adjustments (barber_id, branch_id, type, amount, balance_after, reason, transaction_id, created_by)
  values (b.id, b.branch_id, 'commission', v_cred, v_bal, p_description, v_tx, 'system');

  return v_tx;
end $$;

-- Edit a transaction amount with audit log (reason required when lowering)
create or replace function edit_transaction_price(
  p_tx_id         uuid,
  p_new_price     numeric,
  p_new_baksheesh numeric,
  p_reason        text,
  p_editor        text,
  p_tip_to_wallet boolean default true
) returns void language plpgsql security definer set search_path = public as $$
declare
  tx       transactions;
  v_comm   numeric;
  v_delta  numeric;
  v_tip    numeric;
  v_bal    numeric;
begin
  select * into tx from transactions where id = p_tx_id for update;
  if not found then raise exception 'TX_NOT_FOUND'; end if;
  if p_new_price is null or p_new_price < 0 then raise exception 'INVALID_AMOUNT'; end if;
  v_tip := coalesce(p_new_baksheesh, tx.baksheesh_amount);
  if v_tip < 0 then raise exception 'INVALID_AMOUNT'; end if;
  if (p_new_price < tx.final_price or v_tip < tx.baksheesh_amount)
     and coalesce(btrim(p_reason), '') = '' then
    raise exception 'REASON_REQUIRED';
  end if;

  v_comm  := round(p_new_price * tx.commission_rate / 100, 2);
  v_delta := (v_comm - tx.commission_amount)
           + case when p_tip_to_wallet then (v_tip - tx.baksheesh_amount) else 0 end;

  insert into transaction_price_logs (transaction_id, branch_id, barber_id, old_price, new_price,
    old_baksheesh, new_baksheesh, reason, edited_by)
  values (tx.id, tx.branch_id, tx.barber_id, tx.final_price, p_new_price,
    tx.baksheesh_amount, v_tip, nullif(btrim(coalesce(p_reason,'')), ''), p_editor);

  update transactions set
    final_price        = p_new_price,
    baksheesh_amount   = v_tip,
    commission_amount  = v_comm,
    shop_share_amount  = p_new_price - v_comm,
    discrepancy_type   = case when p_new_price < expected_price then 'decrease'
                              when p_new_price > expected_price then 'increase' else 'none' end,
    discrepancy_reason = coalesce(nullif(btrim(coalesce(p_reason,'')), ''), discrepancy_reason)
  where id = tx.id;

  if v_delta <> 0 then
    update barbers set wallet_balance = wallet_balance + v_delta where id = tx.barber_id
    returning wallet_balance into v_bal;
    insert into wallet_adjustments (barber_id, branch_id, type, amount, balance_after, reason, transaction_id, created_by)
    values (tx.barber_id, tx.branch_id, 'price_edit', v_delta, v_bal, p_reason, tx.id, p_editor);
  end if;
end $$;

-- Owner wallet operations: deduction (ناقص), payouts, bonus, savings rollover
create or replace function apply_wallet_adjustment(
  p_barber_id uuid,
  p_type      text,
  p_amount    numeric,
  p_reason    text,
  p_note      text,
  p_by        text
) returns numeric language plpgsql security definer set search_path = public as $$
declare
  b        barbers;
  v_amt    numeric := coalesce(p_amount, 0);
  v_effect numeric := 0;
  v_save   numeric := 0;
begin
  select * into b from barbers where id = p_barber_id for update;
  if not found then raise exception 'BARBER_NOT_FOUND'; end if;

  if p_type = 'full_payout' then
    v_amt := greatest(b.wallet_balance, 0);
    if v_amt = 0 then raise exception 'NOTHING_TO_PAY'; end if;
    v_effect := -v_amt;
  else
    if v_amt <= 0 then raise exception 'INVALID_AMOUNT'; end if;
    case p_type
      when 'deduction' then
        if coalesce(btrim(p_reason), '') = '' then raise exception 'REASON_REQUIRED'; end if;
        v_effect := -v_amt;
      when 'partial_payout' then v_effect := -v_amt;
      when 'bonus'          then v_effect :=  v_amt;
      when 'reimbursement'  then v_effect :=  v_amt;
      when 'rollover_save' then
        if v_amt > b.wallet_balance then raise exception 'AMOUNT_EXCEEDS_BALANCE'; end if;
        v_effect := -v_amt; v_save := v_amt;
      when 'rollover_release' then
        if v_amt > b.saved_rollover_balance then raise exception 'AMOUNT_EXCEEDS_SAVINGS'; end if;
        v_effect := v_amt; v_save := -v_amt;
      else raise exception 'INVALID_TYPE';
    end case;
  end if;

  update barbers
     set wallet_balance = wallet_balance + v_effect,
         saved_rollover_balance = saved_rollover_balance + v_save
   where id = b.id;

  insert into wallet_adjustments (barber_id, branch_id, type, amount, savings_delta, balance_after, reason, note, created_by)
  values (b.id, b.branch_id, p_type, v_effect, v_save, b.wallet_balance + v_effect,
          nullif(btrim(coalesce(p_reason,'')), ''), p_note, coalesce(p_by, 'owner'));

  return b.wallet_balance + v_effect;
end $$;

-- Hidden bonus: add what is left of a day's pool to that barber's last service
create or replace function flush_bonus_pool(p_barber_id uuid, p_date date)
returns numeric language plpgsql security definer set search_path = public as $$
declare
  pool  barber_bonus_pools;
  tx    transactions;
  v_rem numeric;
  v_bal numeric;
begin
  select * into pool from barber_bonus_pools where barber_id = p_barber_id and pool_date = p_date for update;
  if not found then return 0; end if;
  v_rem := pool.total_amount - pool.distributed_amount;
  if v_rem <= 0 then return 0; end if;
  select * into tx from transactions where barber_id = p_barber_id and business_date = p_date
   order by created_at desc limit 1 for update;
  if not found then return 0; end if;  -- no service yet: keep the pool for later

  update transactions set bonus_amount = bonus_amount + v_rem where id = tx.id;
  update barber_bonus_pools set distributed_amount = total_amount where id = pool.id;
  update barbers set wallet_balance = wallet_balance + v_rem where id = p_barber_id returning wallet_balance into v_bal;
  insert into wallet_adjustments (barber_id, branch_id, type, amount, balance_after, reason, transaction_id, created_by)
  values (p_barber_id, tx.branch_id, 'commission', v_rem, v_bal, tx.description, tx.id, 'system');
  return v_rem;
end $$;

-- Hidden bonus: owner one-off top-up for a day (random amount between min and max)
create or replace function add_bonus_pool(p_barber_id uuid, p_date date, p_min numeric, p_max numeric)
returns numeric language plpgsql security definer set search_path = public as $$
declare
  b barbers;
  v_amt numeric;
begin
  if p_min < 0 or p_max < p_min or p_max <= 0 then raise exception 'INVALID_AMOUNT'; end if;
  select * into b from barbers where id = p_barber_id;
  if not found then raise exception 'BARBER_NOT_FOUND'; end if;
  v_amt := round(p_min + random() * (p_max - p_min));
  perform _bonus_pool_for(b.id, b.branch_id, p_date);  -- materialise the rule pool first
  insert into barber_bonus_pools (barber_id, branch_id, pool_date, total_amount)
  values (b.id, b.branch_id, p_date, v_amt)
  on conflict (barber_id, pool_date) do update set total_amount = barber_bonus_pools.total_amount + excluded.total_amount;
  return v_amt;
end $$;

-- Monthly reset: archive totals (incl. bonus) then clear the detailed rows
create or replace function archive_and_reset_month(p_branch_id uuid, p_year int, p_month int)
returns monthly_archive_summaries language plpgsql security definer set search_path = public as $$
declare
  v_from date := make_date(p_year, p_month, 1);
  v_to   date := (make_date(p_year, p_month, 1) + interval '1 month')::date;
  v_cnt int; v_rev numeric; v_comm numeric; v_shop numeric; v_tip numeric; v_bonus numeric; v_exp numeric;
  v_break jsonb;
  r monthly_archive_summaries;
begin
  select count(*), coalesce(sum(final_price),0), coalesce(sum(commission_amount),0),
         coalesce(sum(shop_share_amount),0), coalesce(sum(baksheesh_amount),0), coalesce(sum(bonus_amount),0)
    into v_cnt, v_rev, v_comm, v_shop, v_tip, v_bonus
    from transactions
   where branch_id = p_branch_id and business_date >= v_from and business_date < v_to;

  select coalesce(sum(amount),0) into v_exp
    from shop_expenses
   where branch_id = p_branch_id and expense_date >= v_from and expense_date < v_to
     and deleted_at is null;   -- deleted expenses never count

  select coalesce(jsonb_agg(x), '[]'::jsonb) into v_break from (
    select t.barber_id, b.display_name, count(*) as count,
           sum(t.final_price) as revenue, sum(t.commission_amount) as commission,
           sum(t.baksheesh_amount) as baksheesh, sum(t.bonus_amount) as bonus
      from transactions t join barbers b on b.id = t.barber_id
     where t.branch_id = p_branch_id and t.business_date >= v_from and t.business_date < v_to
     group by t.barber_id, b.display_name
  ) x;

  insert into monthly_archive_summaries as m (branch_id, year, month, transactions_count, total_revenue,
      total_commission, total_shop_share, total_baksheesh, total_bonus, total_expenses, net_profit, barber_breakdown)
  values (p_branch_id, p_year, p_month, v_cnt, v_rev, v_comm, v_shop, v_tip, v_bonus, v_exp,
          v_shop - v_exp - v_bonus, v_break)
  on conflict (branch_id, year, month) do update set
      transactions_count = m.transactions_count + excluded.transactions_count,
      total_revenue      = m.total_revenue      + excluded.total_revenue,
      total_commission   = m.total_commission   + excluded.total_commission,
      total_shop_share   = m.total_shop_share   + excluded.total_shop_share,
      total_baksheesh    = m.total_baksheesh    + excluded.total_baksheesh,
      total_bonus        = m.total_bonus        + excluded.total_bonus,
      total_expenses     = m.total_expenses     + excluded.total_expenses,
      net_profit         = m.net_profit         + excluded.net_profit,
      barber_breakdown   = m.barber_breakdown   || excluded.barber_breakdown,
      archived_at        = now()
  returning * into r;

  delete from transactions        where branch_id = p_branch_id and business_date >= v_from and business_date < v_to;
  delete from shop_expenses       where branch_id = p_branch_id and expense_date  >= v_from and expense_date  < v_to;
  delete from wallet_adjustments  where branch_id = p_branch_id and business_date >= v_from and business_date < v_to;
  delete from barber_bonus_pools  where branch_id = p_branch_id and pool_date     >= v_from and pool_date     < v_to;
  delete from queue_tickets       where branch_id = p_branch_id and service_date  >= v_from and service_date  < v_to
                                    and status in ('done','cancelled','no_show');
  return r;
end $$;

-- Grace period: expire called clients whose barber-chosen grace is over → no_show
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


-- =====================================================================
-- 6. GRANTS  (functions: server only; tables: service_role)
-- =====================================================================
revoke execute on function verify_barber_pin(uuid, text)                                                     from public, anon, authenticated;
revoke execute on function set_barber_pin(uuid, text)                                                        from public, anon, authenticated;
revoke execute on function _bonus_pool_for(uuid, uuid, date)                                                 from public, anon, authenticated;
revoke execute on function complete_ticket(uuid, uuid[], uuid, text, numeric, numeric, numeric, text, boolean) from public, anon, authenticated;
revoke execute on function edit_transaction_price(uuid, numeric, numeric, text, text, boolean)               from public, anon, authenticated;
revoke execute on function apply_wallet_adjustment(uuid, text, numeric, text, text, text)                    from public, anon, authenticated;
revoke execute on function flush_bonus_pool(uuid, date)                                                      from public, anon, authenticated;
revoke execute on function add_bonus_pool(uuid, date, numeric, numeric)                                      from public, anon, authenticated;
revoke execute on function archive_and_reset_month(uuid, int, int)                                           from public, anon, authenticated;
revoke execute on function alami_expire_grace()                                                              from public, anon, authenticated;

grant usage on schema public to service_role;
grant all privileges on all tables    in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;


-- =====================================================================
-- 7. SCHEDULED JOB: expire grace periods every minute (pg_cron)
--    Skipped quietly where pg_cron is unavailable – the app also expires
--    tickets on every queue read / booking.
-- =====================================================================
do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'alami-expire-grace';
  perform cron.schedule('alami-expire-grace', '* * * * *', 'select public.alami_expire_grace()');
exception when others then
  raise notice 'pg_cron not available (%): grace expiry will run from the app only', sqlerrm;
end $$;


-- =====================================================================
-- 8. SEED DATA (demo)
--    Barber PINs:  Salon 1 → يوسف 1111 · حمزة 2222 · أنس 3333
--                  Salon 2 → كريم 4444 · المهدي 5555
--    Owner wallet QR (demo): /admin/barber/demo-youssef-qr …
-- =====================================================================
do $$
declare
  s1 uuid; s2 uuid;
  y uuid; h uuid; a uuid; k uuid; m uuid;
  sv_cut1 uuid; sv_beard1 uuid; sv_mask1 uuid; sv_style1 uuid; sv_kids1 uuid;
  sv_cut2 uuid; sv_beard2 uuid; sv_mask2 uuid;
  off_sun1 uuid;
  tk uuid;
  d date := alami_today();
begin
  insert into branches (name, slug, address, location_url, phone, open_time, close_time, default_slot_minutes)
  values ('Salon 1 – علامي', 'salon-1', 'حي المحمدي، الدار البيضاء', 'https://maps.google.com/?q=Casablanca', '0600000001', '09:00', '22:00', 35)
  returning id into s1;
  insert into branches (name, slug, address, location_url, phone, open_time, close_time, default_slot_minutes)
  values ('Salon 2 – علامي', 'salon-2', 'شارع محمد الخامس، الرباط', 'https://maps.google.com/?q=Rabat', '0600000002', '10:00', '21:00', 40)
  returning id into s2;

  insert into barbers (branch_id, display_name, chair_number, pin_hash, commission_rate, barber_qr_code)
  values (s1, 'يوسف', 1, extensions.crypt('1111', extensions.gen_salt('bf')), 50, 'demo-youssef-qr') returning id into y;
  insert into barbers (branch_id, display_name, chair_number, pin_hash, commission_rate, barber_qr_code)
  values (s1, 'حمزة', 2, extensions.crypt('2222', extensions.gen_salt('bf')), 40, 'demo-hamza-qr') returning id into h;
  insert into barbers (branch_id, display_name, chair_number, pin_hash, commission_rate, wallet_balance, barber_qr_code)
  values (s1, 'أنس', 3, extensions.crypt('3333', extensions.gen_salt('bf')), 30, -150, 'demo-anas-qr') returning id into a;
  insert into barbers (branch_id, display_name, chair_number, pin_hash, commission_rate, barber_qr_code)
  values (s2, 'كريم', 1, extensions.crypt('4444', extensions.gen_salt('bf')), 50, 'demo-karim-qr') returning id into k;
  insert into barbers (branch_id, display_name, chair_number, pin_hash, commission_rate, barber_qr_code)
  values (s2, 'المهدي', 2, extensions.crypt('5555', extensions.gen_salt('bf')), 40, 'demo-mehdi-qr') returning id into m;

  -- Services (emoji column = Bootstrap icon name)
  insert into service_bubbles (branch_id, name_darja, name_ar, emoji, duration_minutes, price, sort_order)
    values (s1, 'حسانة', 'حلاقة الشعر', 'scissors', 30, 40, 1) returning id into sv_cut1;
  insert into service_bubbles (branch_id, name_darja, name_ar, emoji, duration_minutes, price, sort_order)
    values (s1, 'اللحية', 'تشذيب اللحية', 'brush', 15, 20, 2) returning id into sv_beard1;
  insert into service_bubbles (branch_id, name_darja, name_ar, emoji, duration_minutes, price, sort_order)
    values (s1, 'ماسك للوجه', 'قناع للوجه', 'magic', 10, 25, 3) returning id into sv_mask1;
  insert into service_bubbles (branch_id, name_darja, name_ar, emoji, duration_minutes, price, sort_order)
    values (s1, 'سشوار و جيل', 'تصفيف الشعر', 'wind', 10, 15, 4) returning id into sv_style1;
  insert into service_bubbles (branch_id, name_darja, name_ar, emoji, duration_minutes, price, sort_order)
    values (s1, 'حسانة الدراري', 'حلاقة الأطفال', 'kid', 25, 30, 5) returning id into sv_kids1;
  insert into service_bubbles (branch_id, name_darja, name_ar, emoji, duration_minutes, price, sort_order)
    values (s2, 'حسانة', 'حلاقة الشعر', 'scissors', 30, 45, 1) returning id into sv_cut2;
  insert into service_bubbles (branch_id, name_darja, name_ar, emoji, duration_minutes, price, sort_order)
    values (s2, 'اللحية', 'تشذيب اللحية', 'brush', 15, 25, 2) returning id into sv_beard2;
  insert into service_bubbles (branch_id, name_darja, name_ar, emoji, duration_minutes, price, sort_order)
    values (s2, 'ماسك للوجه', 'قناع للوجه', 'magic', 10, 30, 3) returning id into sv_mask2;

  -- Offers
  insert into special_offers (branch_id, title_darja, title_ar, description_darja, description_ar,
      days_of_week, price, duration_minutes, included_service_ids)
  values (s1, 'عرض الحد', 'عرض يوم الأحد', 'حسانة + لحية + ماسك غير ب 60 درهم نهار الحد',
      'حلاقة + لحية + قناع بـ 60 درهمًا يوم الأحد', '{0}', 60, 45, array[sv_cut1, sv_beard1, sv_mask1])
  returning id into off_sun1;
  insert into special_offers (branch_id, title_darja, title_ar, description_darja, description_ar,
      days_of_week, start_time, end_time, price, duration_minutes, included_service_ids)
  values (s1, 'عرض الصباح', 'عرض الصباح', 'حسانة ب 30 درهم من 10 حتى 13 (الاثنين → الخميس)',
      'حلاقة بـ 30 درهمًا من 10 إلى 13 (الاثنين → الخميس)', '{1,2,3,4}', '10:00', '13:00', 30, 30, array[sv_cut1]);
  insert into special_offers (branch_id, title_darja, title_ar, description_darja, description_ar,
      days_of_week, price, duration_minutes, included_service_ids)
  values (s2, 'باكاج الحد', 'باقة الأحد', 'حسانة + لحية ب 55 درهم', 'حلاقة + لحية بـ 55 درهمًا', '{0}', 55, 45,
      array[sv_cut2, sv_beard2]);

  -- Schedule rules (breaks)
  insert into barber_schedule_rules (barber_id, kind, label, start_time, end_time, effective_from)
  values (y, 'break', 'lunch', '13:00', '14:00', d - 30),
         (h, 'break', 'lunch', '13:30', '14:15', d - 30),
         (h, 'break', 'evening', '18:00', '18:20', d - 30),
         (a, 'break', 'morning', '11:00', '11:15', d - 30),
         (a, 'break', 'lunch', '14:00', '15:00', d - 30),
         (k, 'break', 'lunch', '13:00', '14:00', d - 30),
         (m, 'break', 'lunch', '14:00', '14:45', d - 30);
  -- أنس leaves early on Fridays
  insert into barber_schedule_rules (barber_id, kind, label, start_time, days_of_week, effective_from)
  values (a, 'away_until_close', 'away', '19:00', '{5}', d - 30);

  -- Days off: المهدي is off in 2 → 3 days
  insert into barber_days_off (barber_id, start_date, end_date, reason)
  values (m, d + 2, d + 3, 'سفر');

  -- Hidden bonus: أنس gets a 10–15 DH daily pool
  insert into barber_bonus_rules (barber_id, min_amount, max_amount, is_active) values (a, 10, 15, true);

  -- Today's live queue (sample)
  insert into queue_tickets (branch_id, barber_id, ticket_code, queue_number, client_name, service_ids,
      duration_minutes, expected_price, status, sort_at, started_at)
  values (s1, y, 'DEMO0001', 1, 'سعيد', array[sv_cut1, sv_beard1], 45, 60, 'in_service', now() - interval '40 minutes', now() - interval '10 minutes');
  insert into queue_tickets (branch_id, barber_id, ticket_code, queue_number, client_name, service_ids,
      duration_minutes, expected_price, sort_at)
  values (s1, y, 'DEMO0002', 2, 'عمر', array[sv_cut1], 30, 40, now() - interval '30 minutes'),
         (s1, y, 'DEMO0003', 3, 'زكرياء', array[sv_cut1, sv_mask1], 40, 65, now() - interval '20 minutes'),
         (s1, h, 'DEMO0004', 1, 'إلياس', array[sv_kids1], 25, 30, now() - interval '15 minutes');
  insert into queue_tickets (branch_id, barber_id, ticket_code, queue_number, client_name, service_ids,
      duration_minutes, expected_price, sort_at, is_walk_in)
  values (s1, h, 'DEMO0005', 2, 'با عبد الله', array[sv_cut1], 30, 40, now() - interval '5 minutes', true);

  -- Yesterday's transactions (for reports)
  insert into queue_tickets (branch_id, barber_id, ticket_code, queue_number, service_date, client_name,
      duration_minutes, expected_price, status, finished_at)
  values (s1, y, 'DEMOOLD1', 1, d - 1, 'ياسين', 30, 40, 'done', now() - interval '1 day') returning id into tk;

  insert into transactions (branch_id, barber_id, ticket_id, client_name, service_ids, description, expected_price, final_price,
      commission_rate, commission_amount, shop_share_amount, baksheesh_amount, business_date, created_at)
  values
    (s1, y, tk,   'ياسين', array[sv_cut1], 'حسانة', 40, 40, 50, 20, 20, 5, d - 1, now() - interval '1 day'),
    (s1, y, null, 'رضا', array[sv_cut1, sv_beard1], 'حسانة + اللحية', 60, 60, 50, 30, 30, 0, d - 1, now() - interval '1 day'),
    (s1, h, null, 'نبيل', array[sv_cut1], 'حسانة', 40, 50, 40, 20, 30, 10, d - 1, now() - interval '1 day'),
    (s1, a, null, 'أيوب', array[sv_kids1], 'حسانة الدراري', 30, 30, 30, 9, 21, 0, d - 1, now() - interval '1 day'),
    (s2, k, null, 'حمزة ب', array[sv_cut2], 'حسانة', 45, 45, 50, 22.5, 22.5, 0, d - 1, now() - interval '1 day');
  insert into transactions (branch_id, barber_id, client_name, service_ids, description, expected_price, final_price,
      commission_rate, commission_amount, shop_share_amount, baksheesh_amount, discrepancy_type, discrepancy_reason, business_date, created_at)
  values (s1, h, 'صديق', array[sv_cut1], 'حسانة', 40, 30, 40, 12, 18, 0, 'decrease', 'صاحب – تخفيض', d - 1, now() - interval '1 day');

  update barbers set wallet_balance = 55   where id = y;   -- 20+5 + 30
  update barbers set wallet_balance = 42   where id = h;   -- 20+10 + 12
  update barbers set wallet_balance = 22.5 where id = k;

  insert into wallet_adjustments (barber_id, branch_id, type, amount, balance_after, reason, created_by, business_date)
  values (a, s1, 'deduction', -159, -159, 'قرض (سلف)', 'owner', d - 2),
         (a, s1, 'commission', 9, -150, 'حسانة الدراري', 'system', d - 1);

  -- Side expenses (شريتي من زنقة)
  insert into shop_expenses (branch_id, barber_id, description, category, amount, paid_by, expense_date)
  values (s1, y, 'زيزوار (شفرات)', 'supplies', 35, 'barber_pocket', d - 1),
         (s1, null, 'جيل', 'supplies', 25, 'shop_cash', d - 1),
         (s1, h, 'قراعي ديال الما', 'drinks', 12, 'shop_cash', d);
end $$;


-- =====================================================================
-- 9. Ask the Supabase API (PostgREST) to reload its schema cache now
-- =====================================================================
notify pgrst, 'reload schema';
