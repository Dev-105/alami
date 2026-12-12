-- =====================================================================
--  Alami (النوبة) – CLEAN ACTIVITY & MONEY (keep the barbers)
--
--  Deletes everything that happened, starts the money from zero:
--    · queue tickets, requests, bookings
--    · services done (transactions), price edits
--    · wallet movements – and every barber's balance + savings back to 0
--    · expenses / purchases (all, incl. points-store gifts), hidden bonus pools
--    · monthly archives (annual totals)
--    · games, plays, saved prizes
--    · points store: products + redemptions, customers + coins
--    · products wallet (product sales / purchases), credits (نوار) with the services
--    · customer push alerts, anti-abuse logs, Excel export history
--
--  KEEPS: salons, barbers (name, chair, PIN, %, QR login), their rest times
--  (breaks / away rules), days off, hidden-bonus settings, services & offers,
--  and the barber / owner notification subscriptions.
--
--  ⚠ IRREVERSIBLE – download any Excel report you still need first.
--  Safe to run more than once; tables from migrations not yet run are skipped.
--  HOW TO RUN:  Supabase Dashboard → SQL Editor → New query → paste → Run.
-- =====================================================================

do $$
declare
  t text;
  wipe text[] := array[
    -- games, prizes, points store, customers / coins (migrations 009–012)
    'customer_rewards', 'game_plays', 'games',
    'store_redemptions', 'store_products', 'coin_ledger', 'customers',
    -- money (incl. the products wallet)
    'bank_transfers', 'bank_movements', 'attendance',
    'product_moves', 'transaction_price_logs', 'wallet_adjustments', 'transactions',
    'shop_expenses', 'barber_bonus_pools', 'monthly_archive_summaries',
    -- queue (+ complaints about turns, migration 015)
    'complaints', 'queue_tickets',
    -- logs
    'notification_log', 'client_action_log', 'client_blocks', 'daily_exports'
  ];
begin
  -- customer alerts belong to tickets → removed; barber / owner alerts are kept
  if to_regclass('public.push_subscriptions') is not null then
    delete from public.push_subscriptions where role = 'customer';
  end if;

  foreach t in array wipe loop
    if to_regclass('public.' || t) is not null then
      -- no CASCADE: a table outside this list (barbers, branches…) can never be emptied by accident
      execute format('delete from public.%I', t);
    end if;
  end loop;

  -- every barber starts again from 0 (balance + savings); profile and schedule untouched
  update public.barbers set wallet_balance = 0, saved_rollover_balance = 0;
end $$;

-- Check: activity must be 0, barbers / rest times still there
select
  (select count(*) from public.queue_tickets)                    as tickets,
  (select count(*) from public.transactions)                     as services_done,
  (select count(*) from public.shop_expenses)                    as expenses,
  (select coalesce(sum(abs(wallet_balance) + abs(saved_rollover_balance)), 0) from public.barbers) as money_left_on_barbers,
  (select count(*) from public.barbers)                          as barbers_kept,
  (select count(*) from public.barber_schedule_rules)            as rest_times_kept,
  (select count(*) from public.barber_days_off)                  as days_off_kept,
  (select count(*) from public.branches)                         as salons_kept;
