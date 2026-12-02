-- =====================================================================
--  Alami – migration 012
--   · queue_tickets.status 'rejected' : an after-hours request the barber/owner refused
--   · customer_rewards : a game prize won WITHOUT an active turn is saved on the
--                        customer (phone) and attached to their next ticket
--   · game_play  : works without a ticket; one play per customer (or device) per game
--   · raffle_draw: winners without a ticket get their prize saved for the next visit
--  Requires migrations 009 + 010.  Safe to re-run, keeps data.
--  Supabase → SQL Editor → paste → Run
-- =====================================================================

alter table queue_tickets drop constraint if exists queue_tickets_status_check;
alter table queue_tickets add constraint queue_tickets_status_check
  check (status in ('requested','waiting','called','in_service','done','cancelled','no_show','rejected'));

create table if not exists customer_rewards (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customers(id) on delete cascade,
  game_id      uuid references games(id) on delete set null,
  play_id      uuid references game_plays(id) on delete set null,
  reward       jsonb not null,
  status       text not null default 'saved' check (status in ('saved','used','expired')),
  ticket_id    uuid references queue_tickets(id) on delete set null,
  created_at   timestamptz not null default now(),
  used_at      timestamptz
);
create index if not exists customer_rewards_open_idx on customer_rewards(customer_id, status, created_at);

alter table customer_rewards enable row level security;
grant all privileges on customer_rewards to service_role;

-- one play per game: per ticket, and per customer / device when known
create or replace function game_play(p_game uuid, p_ticket uuid, p_customer uuid, p_phone text, p_device text, p_win boolean, p_reward jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g games; n int; w boolean := p_win; r game_plays;
begin
  select * into g from games where id = p_game for update;
  if g.id is null or not g.is_active then raise exception 'GAME_CLOSED'; end if;
  if g.starts_at is not null and now() < g.starts_at then raise exception 'GAME_NOT_STARTED'; end if;
  if g.ends_at   is not null and now() >= g.ends_at  then raise exception 'GAME_CLOSED'; end if;
  if exists (
    select 1 from game_plays
     where game_id = p_game
       and ((p_ticket is not null and ticket_id = p_ticket)
         or (p_customer is not null and customer_id = p_customer)
         or (p_ticket is null and p_device is not null and device_id = p_device))
  ) then raise exception 'ALREADY_PLAYED'; end if;
  select count(*) into n from game_plays where game_id = p_game and won;
  if n >= g.max_winners then w := false; end if;
  insert into game_plays (game_id, ticket_id, customer_id, phone, device_id, won, reward)
  values (p_game, p_ticket, p_customer, p_phone, p_device, w, case when w then p_reward else null end)
  returning * into r;
  if w and p_ticket is not null then
    update queue_tickets set game_reward = p_reward where id = p_ticket;
  elsif w and p_customer is not null and coalesce(p_reward->>'type', '') <> 'coins' then  -- coins are credited at once
    -- no turn yet: keep the prize on the customer for the next visit
    insert into customer_rewards (customer_id, game_id, play_id, reward) values (p_customer, p_game, r.id, p_reward);
  end if;
  return to_jsonb(r) || jsonb_build_object('winners_left', greatest(g.max_winners - n - (case when w then 1 else 0 end), 0));
end $$;

create or replace function raffle_draw(p_game uuid, p_reward jsonb)
returns setof game_plays language plpgsql security definer set search_path = public as $$
declare g games;
begin
  select * into g from games where id = p_game for update;
  if g.id is null or g.kind <> 'raffle' or g.drawn_at is not null then return; end if;
  if g.ends_at is null or now() < g.ends_at then return; end if;
  update games set drawn_at = now() where id = p_game;
  return query
    update game_plays p set won = true, reward = p_reward
     where p.id in (select id from game_plays where game_id = p_game order by random() limit g.max_winners)
    returning p.*;
  update queue_tickets q set game_reward = p_reward
   where q.id in (select ticket_id from game_plays where game_id = p_game and won and ticket_id is not null)
     and q.status in ('requested','waiting','called','in_service');
  -- winners without an active turn: the prize waits for their next ticket
  insert into customer_rewards (customer_id, game_id, play_id, reward)
  select p.customer_id, p_game, p.id, p_reward
    from game_plays p
    left join queue_tickets q on q.id = p.ticket_id
   where p.game_id = p_game and p.won and p.customer_id is not null
     and coalesce(p_reward->>'type', '') <> 'coins'
     and (q.id is null or q.status not in ('requested','waiting','called','in_service'));
end $$;

revoke execute on function game_play(uuid, uuid, uuid, text, text, boolean, jsonb) from public, anon, authenticated;
revoke execute on function raffle_draw(uuid, jsonb) from public, anon, authenticated;
grant execute on function game_play(uuid, uuid, uuid, text, text, boolean, jsonb) to service_role;
grant execute on function raffle_draw(uuid, jsonb) to service_role;

notify pgrst, 'reload schema';
