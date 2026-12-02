-- =====================================================================
--  Alami – migration 009: after-hours requests, business-day rollover,
--  games (wheel / raffle / scratch / questions / gift box) with winner caps,
--  customer coins (النقاط) and the points store (متجر النقاط).
--  Safe to re-run, keeps data.  Supabase → SQL Editor → paste → Run
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Shop "today" rolls over in the morning (not at midnight):
--    00:01 after a 23:00 close still belongs to the running day.
--    Same fixed offset as the app (+00:00) and the same rollover hour (08:00).
-- ---------------------------------------------------------------------
create or replace function alami_today() returns date
language sql stable as $$
  select ((now() at time zone 'UTC') + interval '0 minutes' - interval '8 hours')::date
$$;

-- ---------------------------------------------------------------------
-- 2. Queue tickets: 'requested' (after hours, awaiting approval) + game / coins / feedback
-- ---------------------------------------------------------------------
alter table queue_tickets drop constraint if exists queue_tickets_status_check;
alter table queue_tickets add constraint queue_tickets_status_check
  check (status in ('requested','waiting','called','in_service','done','cancelled','no_show'));
alter table queue_tickets add column if not exists request_note  text;
alter table queue_tickets add column if not exists customer_id   uuid;
alter table queue_tickets add column if not exists game_reward   jsonb;          -- prize won (shown to the barber)
alter table queue_tickets add column if not exists rating        int check (rating between 1 and 5);
alter table queue_tickets add column if not exists feedback      text;
alter table queue_tickets add column if not exists paid_claim    numeric(10,2);  -- what the customer says they paid
alter table queue_tickets add column if not exists paid_mismatch boolean not null default false;
alter table queue_tickets add column if not exists coins_awarded int;
create index if not exists tickets_requested_idx on queue_tickets(branch_id, status) where status = 'requested';

-- ---------------------------------------------------------------------
-- 3. Customers & coins (identified by phone number – no account / login)
-- ---------------------------------------------------------------------
create table if not exists customers (
  id            uuid primary key default gen_random_uuid(),
  phone         text not null unique,
  name          text,
  coins         int  not null default 0 check (coins >= 0),
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);

create table if not exists coin_ledger (
  id             uuid primary key default gen_random_uuid(),
  customer_id    uuid not null references customers(id) on delete cascade,
  delta          int  not null,
  balance_after  int  not null,
  reason         text not null,              -- welcome | service | game | redeem | refund | admin
  ticket_id      uuid references queue_tickets(id) on delete set null,
  ref_id         uuid,                       -- game play / redemption id
  created_at     timestamptz not null default now()
);
create index if not exists coin_ledger_customer_idx on coin_ledger(customer_id, created_at desc);

do $$ begin
  alter table queue_tickets add constraint queue_tickets_customer_fk foreign key (customer_id) references customers(id) on delete set null;
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- 4. Games
-- ---------------------------------------------------------------------
create table if not exists games (
  id                    uuid primary key default gen_random_uuid(),
  branch_id             uuid references branches(id) on delete cascade,  -- null = all salons
  kind                  text not null check (kind in ('wheel','raffle','scratch','quiz','giftbox')),
  title                 text not null,
  description           text,
  is_active             boolean not null default true,
  starts_at             timestamptz,
  ends_at               timestamptz,
  show_countdown        boolean not null default true,
  eligible_service_ids  uuid[] not null default '{}',  -- empty = any service
  max_winners           int not null default 1 check (max_winners >= 0),
  win_chance            numeric(5,2) not null default 20 check (win_chance between 0 and 100),
  require_phone         boolean not null default true,
  reward_type           text not null default 'percent' check (reward_type in ('service','item','percent','coins')),
  reward_value          numeric(10,2) not null default 0,  -- % or coins
  reward_label          text,                               -- e.g. "حسانة فابور" / "جيل"
  questions             jsonb not null default '[]',        -- quiz: [{q, options[], answer}]
  created_at            timestamptz not null default now()
);

create table if not exists game_plays (
  id           uuid primary key default gen_random_uuid(),
  game_id      uuid not null references games(id) on delete cascade,
  ticket_id    uuid references queue_tickets(id) on delete set null,
  customer_id  uuid references customers(id) on delete set null,
  phone        text,
  device_id    text,
  won          boolean not null default false,
  reward       jsonb,
  created_at   timestamptz not null default now()
);
create unique index if not exists game_plays_ticket_uq on game_plays(game_id, ticket_id);
create index if not exists game_plays_game_idx on game_plays(game_id, won);

-- ---------------------------------------------------------------------
-- 5. Points store
-- ---------------------------------------------------------------------
create table if not exists store_products (
  id            uuid primary key default gen_random_uuid(),
  branch_id     uuid references branches(id) on delete cascade,  -- null = all salons
  name          text not null,
  description   text,
  price_dh      numeric(10,2) not null default 0 check (price_dh >= 0),
  points_price  int not null check (points_price > 0),
  is_active     boolean not null default true,
  sort_order    int not null default 0,
  created_at    timestamptz not null default now()
);

create table if not exists store_redemptions (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid not null references store_products(id) on delete cascade,
  customer_id  uuid not null references customers(id) on delete cascade,
  points_used  int not null check (points_used > 0),
  discount_dh  numeric(10,2) not null default 0,
  free         boolean not null default false,
  status       text not null default 'pending' check (status in ('pending','done','cancelled')),
  created_at   timestamptz not null default now(),
  done_at      timestamptz
);
create index if not exists store_redemptions_status_idx on store_redemptions(status, created_at desc);

-- ---------------------------------------------------------------------
-- 6. Atomic helpers (server only)
-- ---------------------------------------------------------------------
-- Add / remove coins with a row lock; never below zero. Returns the new balance.
create or replace function coins_apply(p_customer uuid, p_delta int, p_reason text, p_ticket uuid, p_ref uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v int;
begin
  select coins into v from customers where id = p_customer for update;
  if v is null then raise exception 'NOT_FOUND'; end if;
  if v + p_delta < 0 then raise exception 'NOT_ENOUGH_COINS'; end if;
  update customers set coins = v + p_delta, last_seen_at = now() where id = p_customer;
  insert into coin_ledger (customer_id, delta, balance_after, reason, ticket_id, ref_id)
  values (p_customer, p_delta, v + p_delta, p_reason, p_ticket, p_ref);
  return v + p_delta;
end $$;

-- One play per (game, ticket); a win only counts while the winner cap is not reached
-- (game row locked → no race between two customers). Returns the play row as json.
create or replace function game_play(p_game uuid, p_ticket uuid, p_customer uuid, p_phone text, p_device text, p_win boolean, p_reward jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g games; n int; w boolean := p_win; r game_plays;
begin
  select * into g from games where id = p_game for update;
  if g.id is null or not g.is_active then raise exception 'GAME_CLOSED'; end if;
  if g.starts_at is not null and now() < g.starts_at then raise exception 'GAME_NOT_STARTED'; end if;
  if g.ends_at   is not null and now() >= g.ends_at  then raise exception 'GAME_CLOSED'; end if;
  if exists (select 1 from game_plays where game_id = p_game and ticket_id = p_ticket) then raise exception 'ALREADY_PLAYED'; end if;
  select count(*) into n from game_plays where game_id = p_game and won;
  if n >= g.max_winners then w := false; end if;
  insert into game_plays (game_id, ticket_id, customer_id, phone, device_id, won, reward)
  values (p_game, p_ticket, p_customer, p_phone, p_device, w, case when w then p_reward else null end)
  returning * into r;
  if w then update queue_tickets set game_reward = p_reward where id = p_ticket; end if;
  return to_jsonb(r) || jsonb_build_object('winners_left', greatest(g.max_winners - n - (case when w then 1 else 0 end), 0));
end $$;

revoke execute on function coins_apply(uuid, int, text, uuid, uuid) from public, anon, authenticated;
revoke execute on function game_play(uuid, uuid, uuid, text, text, boolean, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 7. Security: RLS on, no policies (server key only) + grants
-- ---------------------------------------------------------------------
alter table customers          enable row level security;
alter table coin_ledger        enable row level security;
alter table games              enable row level security;
alter table game_plays         enable row level security;
alter table store_products     enable row level security;
alter table store_redemptions  enable row level security;

grant all privileges on customers, coin_ledger, games, game_plays, store_products, store_redemptions to service_role;
grant execute on function coins_apply(uuid, int, text, uuid, uuid) to service_role;
grant execute on function game_play(uuid, uuid, uuid, text, text, boolean, jsonb) to service_role;

notify pgrst, 'reload schema';
