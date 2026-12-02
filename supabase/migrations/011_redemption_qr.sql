-- =====================================================================
--  Alami – migration 011: points-store redemptions with a QR code
--   · every redemption gets a short code (shown as a QR the customer saves)
--   · the barber / owner scans it and confirms the hand-over:
--       status 'done', who confirmed, in which salon, and the expense row
--       that books the gift/discount (category 'loyalty', paid by the owner)
--  Requires migration 009.  Safe to re-run, keeps data.
--  Supabase → SQL Editor → paste → Run
-- =====================================================================

alter table store_redemptions add column if not exists code          text;
alter table store_redemptions add column if not exists confirmed_by  text;
alter table store_redemptions add column if not exists branch_id     uuid references branches(id) on delete set null;
alter table store_redemptions add column if not exists expense_id    uuid references shop_expenses(id) on delete set null;

-- codes for redemptions made before this migration
update store_redemptions
   set code = upper(substr(md5(id::text || random()::text), 1, 10))
 where code is null;

create unique index if not exists store_redemptions_code_uq on store_redemptions(code);

notify pgrst, 'reload schema';
