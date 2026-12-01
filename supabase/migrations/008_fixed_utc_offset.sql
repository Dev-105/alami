-- =====================================================================
--  Alami – migration 008: shop "today" uses a fixed UTC offset
--  Time-zone databases disagree about Morocco (GMT+0 vs GMT+1), which shifted
--  opening hours by one hour. The app now uses a fixed offset everywhere
--  (alamiConfig.utcOffset / NEXT_PUBLIC_ALAMI_UTC_OFFSET, default +00:00);
--  the database's "today" follows the same offset.
--  Safe to re-run, keeps data.  Supabase → SQL Editor → paste → Run
-- =====================================================================

-- Change '0 minutes' if you set NEXT_PUBLIC_ALAMI_UTC_OFFSET (e.g. '60 minutes' for +01:00).
create or replace function alami_today() returns date
language sql stable as $$
  select ((now() at time zone 'UTC') + interval '0 minutes')::date
$$;

notify pgrst, 'reload schema';
