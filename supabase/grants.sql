-- =====================================================================
--  Alami – access fix (safe to run any time, does NOT delete data)
--
--  Newer Supabase projects may not grant table privileges automatically.
--  The app's server uses the SECRET key (role: service_role); this gives
--  that role access. anon / authenticated (publishable key) stay locked.
-- =====================================================================

grant usage on schema public to service_role;
grant all privileges on all tables    in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- Service bubbles now use Bootstrap icon names instead of emoji
update service_bubbles set emoji = case emoji
  when '✂️' then 'scissors' when '🧔' then 'brush' when '🧖' then 'magic'
  when '💨' then 'wind' when '👦' then 'kid' else emoji end;
alter table service_bubbles alter column emoji set default 'scissors';

-- Remove emoji from seeded offer titles
update special_offers set title_darja = btrim(regexp_replace(title_darja, '[🔥☀️]', '', 'g')),
                          title_ar    = btrim(regexp_replace(title_ar,    '[🔥☀️]', '', 'g'));
