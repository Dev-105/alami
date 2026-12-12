-- =====================================================================
--  OPTIONAL – call the app every minute, so alerts ("قرب دورك", forgotten بدا / سالا)
--  also go out while nobody has the app open.
--
--  1) On the hosting (Vercel → Settings → Environment Variables) add CRON_SECRET = a long
--     random text, then redeploy.
--  2) Replace the two values below (site address + the same secret) and run this once.
--  To stop it:  select cron.unschedule('alami-tick');
-- =====================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('alami-tick', '* * * * *', $$
  select net.http_get(
    url     := 'https://YOUR-SITE/api/cron/tick',
    headers := jsonb_build_object('Authorization', 'Bearer YOUR-CRON-SECRET')
  );
$$);
