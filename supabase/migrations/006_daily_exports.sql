-- =====================================================================
--  Alami – migration 006: daily Excel export tracking (backlog reminder)
--  Safe to re-run, keeps data.  Supabase → SQL Editor → paste → Run
-- =====================================================================

-- One row per (day, scope) the owner downloaded. scope = 'all' (all branches) or a branch id.
create table if not exists daily_exports (
  id           bigint generated always as identity primary key,
  day          date not null,
  branch_key   text not null default 'all',
  file_name    text,
  exported_at  timestamptz not null default now(),
  times        int not null default 1,
  unique (day, branch_key)
);
create index if not exists daily_exports_day_idx on daily_exports(day);

alter table daily_exports enable row level security;
grant all on daily_exports to service_role;
grant usage, select on all sequences in schema public to service_role;

notify pgrst, 'reload schema';
