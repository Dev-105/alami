-- =====================================================================
--  Alami – migration 002 (safe to run more than once, keeps all data)
--  Run AFTER schema.sql:  Supabase → SQL Editor → paste → Run
--
--   1. Device lock: one active ticket per client device
--   2. Hidden bonus pool per barber (owner-configured, random split)
--   3. Barber quick-login QR + session revocation
--   4. Archive keeps bonus totals
-- =====================================================================

-- 0) Access for the server role (same as grants.sql)
grant usage on schema public to service_role;
grant all privileges on all tables    in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;

-- 1) Device lock -------------------------------------------------------
alter table queue_tickets add column if not exists device_id text;
create index if not exists tickets_device_active_idx
  on queue_tickets(device_id) where status in ('waiting','called','in_service');

-- 2) Bonus pool ---------------------------------------------------------
alter table transactions add column if not exists bonus_amount numeric(10,2) not null default 0;
alter table monthly_archive_summaries add column if not exists total_bonus numeric(14,2) not null default 0;

-- Recurring daily rule: each working day a pool between min and max is created
create table if not exists barber_bonus_rules (
  barber_id   uuid primary key references barbers(id) on delete cascade,
  min_amount  numeric(10,2) not null default 0 check (min_amount >= 0),
  max_amount  numeric(10,2) not null default 0,
  is_active   boolean not null default true,
  updated_at  timestamptz not null default now(),
  check (max_amount >= min_amount)
);

-- One pool per barber per day (from the rule and/or one-off owner top-ups)
create table if not exists barber_bonus_pools (
  id                  uuid primary key default gen_random_uuid(),
  barber_id           uuid not null references barbers(id) on delete cascade,
  branch_id           uuid not null references branches(id) on delete cascade,
  pool_date           date not null default alami_today(),
  total_amount        numeric(10,2) not null default 0 check (total_amount >= 0),
  distributed_amount  numeric(10,2) not null default 0,
  created_at          timestamptz not null default now(),
  unique (barber_id, pool_date)
);
alter table barber_bonus_rules enable row level security;
alter table barber_bonus_pools enable row level security;
grant all on barber_bonus_rules, barber_bonus_pools to service_role;

-- 3) Quick-login QR ------------------------------------------------------
alter table barbers add column if not exists login_token text default encode(extensions.gen_random_bytes(16), 'hex');
update barbers set login_token = encode(extensions.gen_random_bytes(16), 'hex') where login_token is null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'barbers_login_token_key') then
    alter table barbers add constraint barbers_login_token_key unique (login_token);
  end if;
end $$;
alter table barbers add column if not exists session_version int not null default 1;

-- Service bubbles use Bootstrap icon names (same as grants.sql)
update service_bubbles set emoji = case emoji
  when '✂️' then 'scissors' when '🧔' then 'brush' when '🧖' then 'magic'
  when '💨' then 'wind' when '👦' then 'kid' else emoji end;
alter table service_bubbles alter column emoji set default 'scissors';

-- =====================================================================
--  Functions
-- =====================================================================

-- Get (or create from the rule) today's pool for a barber, locked for update.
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

-- Complete a ticket → transaction + commission + hidden random bonus share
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

-- Add whatever is left of a day's pool to the barber's last service of that day.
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

-- Owner one-off top-up for a day (random amount between min and max)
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
  perform _bonus_pool_for(b.id, b.branch_id, p_date);  -- materialise rule pool first
  insert into barber_bonus_pools (barber_id, branch_id, pool_date, total_amount)
  values (b.id, b.branch_id, p_date, v_amt)
  on conflict (barber_id, pool_date) do update set total_amount = barber_bonus_pools.total_amount + excluded.total_amount;
  return v_amt;
end $$;

-- Archive keeps bonus totals; net profit = shop share − expenses − bonus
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
   where branch_id = p_branch_id and expense_date >= v_from and expense_date < v_to;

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

-- Server-only execution
revoke execute on function _bonus_pool_for(uuid, uuid, date)              from public, anon, authenticated;
revoke execute on function flush_bonus_pool(uuid, date)                   from public, anon, authenticated;
revoke execute on function add_bonus_pool(uuid, date, numeric, numeric)   from public, anon, authenticated;
revoke execute on function complete_ticket(uuid, uuid[], uuid, text, numeric, numeric, numeric, text, boolean) from public, anon, authenticated;
revoke execute on function archive_and_reset_month(uuid, int, int)        from public, anon, authenticated;
grant execute on function _bonus_pool_for(uuid, uuid, date)               to service_role;
grant execute on function flush_bonus_pool(uuid, date)                    to service_role;
grant execute on function add_bonus_pool(uuid, date, numeric, numeric)    to service_role;
grant execute on function complete_ticket(uuid, uuid[], uuid, text, numeric, numeric, numeric, text, boolean) to service_role;
grant execute on function archive_and_reset_month(uuid, int, int)         to service_role;
grant execute on all functions in schema public to service_role;

-- Demo: Anas gets a hidden 10–15 DH daily pool
insert into barber_bonus_rules (barber_id, min_amount, max_amount, is_active)
select id, 10, 15, true from barbers where barber_qr_code = 'demo-anas-qr'
on conflict (barber_id) do nothing;

-- Ask PostgREST to reload its schema cache so new columns are visible immediately
notify pgrst, 'reload schema';
