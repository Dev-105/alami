-- =====================================================================
--  Alami – migration 014
--   · app_settings            : owner switches (e.g. merge expenses across salons)
--   · shop_expenses.is_shared : an expense for ALL salons (when expenses are merged)
--   · service_bubbles.is_preselected : services the owner marks as pre-chosen for customers
--   · product_moves.deleted_at: a removed products-wallet entry stays visible, struck through,
--                               and never counts in the balance
--  Requires migration 013.  Safe to re-run, keeps data.
--  Supabase → SQL Editor → paste → Run
-- =====================================================================

create table if not exists app_settings (
  key         text primary key,
  value       jsonb not null default 'null',
  updated_at  timestamptz not null default now()
);
alter table app_settings enable row level security;
grant all privileges on app_settings to service_role;

alter table shop_expenses   add column if not exists is_shared      boolean not null default false;
alter table service_bubbles add column if not exists is_preselected boolean not null default false;
alter table product_moves   add column if not exists deleted_at     timestamptz;

notify pgrst, 'reload schema';
