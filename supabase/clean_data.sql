-- =====================================================================
--  Alami (النوبة) – CLEAN ALL DATA (keep the structure)
--
--  Empties every Alami table: salons, barbers, services, offers, schedules,
--  tickets, transactions, wallets, expenses, bonus, archives, push
--  subscriptions, logs, exports.
--  Tables, functions, security (RLS / grants) and the cron job stay as they
--  are → the app keeps working; you then add everything by hand from the
--  owner panel (/admin): salons → barbers → services.
--
--  ⚠ IRREVERSIBLE: download any Excel export you still need first.
--  Safe to run more than once.
--
--  HOW TO RUN:  Supabase Dashboard → SQL Editor → New query → paste → Run.
-- =====================================================================

truncate table
  public.daily_exports,
  public.client_blocks,
  public.client_action_log,
  public.notification_log,
  public.push_subscriptions,
  public.barber_bonus_pools,
  public.barber_bonus_rules,
  public.monthly_archive_summaries,
  public.wallet_adjustments,
  public.shop_expenses,
  public.transaction_price_logs,
  public.transactions,
  public.queue_tickets,
  public.barber_days_off,
  public.barber_schedule_rules,
  public.special_offers,
  public.service_bubbles,
  public.barbers,
  public.branches
restart identity cascade;

-- Coins, games and the points store (migration 009) – skipped when not installed
do $$
begin
  if to_regclass('public.bank_movements') is not null then
    truncate table public.bank_movements, public.bank_transfers, public.attendance restart identity cascade;
  end if;
  if to_regclass('public.complaints') is not null then
    truncate table public.complaints restart identity cascade;
  end if;
  if to_regclass('public.product_moves') is not null then
    truncate table public.product_moves restart identity cascade;
  end if;
  if to_regclass('public.customer_rewards') is not null then
    truncate table public.customer_rewards restart identity cascade;
  end if;
  if to_regclass('public.customers') is not null then
    truncate table public.store_redemptions, public.store_products, public.game_plays, public.games,
                   public.coin_ledger, public.customers restart identity cascade;
  end if;
end $$;

-- Check: every count must be 0
select
  (select count(*) from public.branches)        as salons,
  (select count(*) from public.barbers)         as barbers,
  (select count(*) from public.service_bubbles) as services,
  (select count(*) from public.queue_tickets)   as tickets,
  (select count(*) from public.transactions)    as transactions;
