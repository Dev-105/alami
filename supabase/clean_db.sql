-- =====================================================================
--  Alami (النوبة) – CLEAN DATABASE (wipe everything Alami created)
--
--  ⚠ DESTRUCTIVE & IRREVERSIBLE: deletes ALL Alami data (salons, barbers,
--    tickets, transactions, wallets, archives, push subscriptions…).
--    Export / back up first if you need anything.
--
--  Removes:  the pg_cron job · every Alami table (+ their indexes, RLS
--            policies, triggers, constraints) · every Alami function, in
--            every old signature from previous versions.
--  Keeps:    Supabase's own schemas (auth, storage, extensions…) and the
--            shared extensions (pgcrypto, pg_cron) – other things may use them.
--
--  Safe to run on an empty database and to run twice.
--  Then run:  supabase/schema_global.sql   (nothing else is needed)
--
--  HOW TO RUN:  Supabase Dashboard → SQL Editor → New query → paste → Run.
-- =====================================================================

-- 1. Scheduled job (only if pg_cron is installed)
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'alami-expire-grace';
  end if;
exception when others then
  raise notice 'cron job not removed (%): ignore if pg_cron is not used', sqlerrm;
end $$;

-- 2. Tables (children first; cascade also drops indexes, policies, triggers, FKs)
drop table if exists public.bank_transfers            cascade;
drop table if exists public.bank_movements            cascade;
drop table if exists public.attendance                cascade;
drop table if exists public.complaints                cascade;
drop table if exists public.app_settings              cascade;
drop table if exists public.product_moves             cascade;
drop table if exists public.customer_rewards          cascade;
drop table if exists public.store_redemptions         cascade;
drop table if exists public.store_products            cascade;
drop table if exists public.game_plays                cascade;
drop table if exists public.games                     cascade;
drop table if exists public.coin_ledger               cascade;
drop table if exists public.customers                 cascade;
drop table if exists public.daily_exports             cascade;
drop table if exists public.client_blocks             cascade;
drop table if exists public.client_action_log         cascade;
drop table if exists public.notification_log          cascade;
drop table if exists public.push_subscriptions        cascade;
drop table if exists public.barber_bonus_pools        cascade;
drop table if exists public.barber_bonus_rules        cascade;
drop table if exists public.monthly_archive_summaries cascade;
drop table if exists public.wallet_adjustments        cascade;
drop table if exists public.shop_expenses             cascade;
drop table if exists public.transaction_price_logs    cascade;
drop table if exists public.transactions              cascade;
drop table if exists public.queue_tickets             cascade;
drop table if exists public.barber_days_off           cascade;
drop table if exists public.barber_schedule_rules     cascade;
drop table if exists public.special_offers            cascade;
drop table if exists public.service_bubbles           cascade;
drop table if exists public.barbers                   cascade;
drop table if exists public.branches                  cascade;

-- 3. Functions – every overload, so signatures from older versions go too
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('alami_today', 'verify_barber_pin', 'set_barber_pin', 'bank_login_verify', 'set_bank_password', '_bonus_pool_for',
                        'complete_ticket', 'edit_transaction_price', 'apply_wallet_adjustment',
                        'flush_bonus_pool', 'add_bonus_pool', 'archive_and_reset_month',
                        'alami_expire_grace', 'coins_apply', 'game_play', 'raffle_draw')
  loop
    execute format('drop function if exists %s cascade', f.sig);
  end loop;
end $$;

-- 4. Tell the Supabase API (PostgREST) the schema changed
notify pgrst, 'reload schema';

-- 5. Check: both counts must be 0
select
  (select count(*) from pg_tables where schemaname = 'public'
     and tablename in ('branches','barbers','service_bubbles','special_offers','barber_schedule_rules',
                       'barber_days_off','queue_tickets','transactions','transaction_price_logs',
                       'shop_expenses','wallet_adjustments','monthly_archive_summaries',
                       'barber_bonus_rules','barber_bonus_pools','push_subscriptions',
                       'notification_log','client_action_log','client_blocks','daily_exports',
                       'customers','coin_ledger','games','game_plays','store_products','store_redemptions','customer_rewards','product_moves','app_settings','complaints','attendance','bank_movements','bank_transfers')) as alami_tables_left,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('alami_today','verify_barber_pin','set_barber_pin', 'bank_login_verify', 'set_bank_password','_bonus_pool_for',
                         'complete_ticket','edit_transaction_price','apply_wallet_adjustment',
                         'flush_bonus_pool','add_bonus_pool','archive_and_reset_month',
                         'alami_expire_grace','coins_apply','game_play','raffle_draw')) as alami_functions_left;
