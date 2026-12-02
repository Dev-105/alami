  -- =====================================================================
  --  Alami – migration 010: real game mechanics
  --   · games.prizes : the outcomes of a game – wheel segments (3+), gift boxes,
  --                    scratch-card prizes. [{label, type, value}], type 'none' = no prize
  --   · raffle       : players enter, the draw happens once at the end time
  --                    (raffle_draw picks the winners atomically, max_winners cap)
  --  Requires migration 009.  Safe to re-run, keeps data.
  --  Supabase → SQL Editor → paste → Run
  -- =====================================================================

  alter table games add column if not exists prizes   jsonb not null default '[]';
  alter table games add column if not exists drawn_at timestamptz;

  -- Raffle draw: random entries win (up to max_winners), once, after ends_at.
  -- p_reward is the prize snapshot stored on each winning play and ticket.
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
    where q.id in (select ticket_id from game_plays where game_id = p_game and won);
  end $$;

  revoke execute on function raffle_draw(uuid, jsonb) from public, anon, authenticated;
  grant execute on function raffle_draw(uuid, jsonb) to service_role;

  notify pgrst, 'reload schema';
