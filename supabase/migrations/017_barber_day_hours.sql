-- =====================================================================
--  Alami – migration 017  (run after 016)
--   · barbers.day_hours : the start / end time the barber chose himself for each weekday,
--     always inside the timeframe the owner allows (work_start / work_end / work_days).
--     { "days": { "1": ["12:00","22:00"], … 0 = Sunday }, "pin": { "date": "…", "h": [s, e] | null } }
--     `pin` keeps TODAY's hours unchanged when he edits them (changes start tomorrow).
--  Safe to run more than once.
-- =====================================================================
alter table barbers add column if not exists day_hours jsonb;

notify pgrst, 'reload schema';
