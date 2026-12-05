-- =====================================================================
--  Alami – migration 015
--   · complaints            : customer complaint ("réclamation") about a barber, from
--                             10 minutes before the turn – description + rating, seen by the owner
--   · transactions.credit_held : credit ("نوار") rule – the barber's share is held back
--                             until the credit is paid, then added to his wallet
--   · wallet_adjustments types 'credit_hold' / 'credit_paid'
--  Safe to run more than once.
-- =====================================================================

create table if not exists complaints (
  id           uuid primary key default gen_random_uuid(),
  ticket_id    uuid references queue_tickets(id) on delete cascade,
  barber_id    uuid references barbers(id) on delete cascade,
  branch_id    uuid references branches(id) on delete cascade,
  client_name  text,
  rating       int  not null check (rating between 1 and 5),
  description  text not null default '',
  status       text not null default 'open' check (status in ('open','resolved')),
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz
);
create unique index if not exists complaints_ticket_uidx on complaints(ticket_id);
create index if not exists complaints_barber_idx on complaints(barber_id, created_at desc);
alter table complaints enable row level security;
grant all privileges on complaints to service_role;

alter table transactions add column if not exists credit_held numeric(12,2) not null default 0;

alter table wallet_adjustments drop constraint if exists wallet_adjustments_type_check;
alter table wallet_adjustments add constraint wallet_adjustments_type_check check (type in (
  'commission','price_edit','deduction','full_payout','partial_payout',
  'rollover_save','rollover_release','bonus','reimbursement','credit_hold','credit_paid'));

-- A service done on credit: take the barber's share back out of his wallet until it is paid.
create or replace function credit_hold(p_tx uuid) returns numeric
language plpgsql security definer set search_path = public as $$
declare
  t   transactions;
  b   barbers;
  amt numeric;
begin
  select * into t from transactions where id = p_tx for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if coalesce(t.credit_held, 0) > 0 or t.credit_settled_at is not null then return 0; end if;
  amt := round(coalesce(t.commission_amount, 0) + coalesce(t.bonus_amount, 0) + coalesce(t.baksheesh_amount, 0), 2);
  if amt <= 0 then return 0; end if;
  select * into b from barbers where id = t.barber_id for update;
  update barbers set wallet_balance = b.wallet_balance - amt where id = b.id;
  insert into wallet_adjustments (barber_id, branch_id, type, amount, balance_after, reason, transaction_id, created_by)
  values (b.id, b.branch_id, 'credit_hold', -amt, b.wallet_balance - amt, 'نوار: ' || coalesce(t.client_name, ''), t.id, 'system');
  update transactions set credit_held = amt where id = t.id;
  return amt;
end $$;

-- The credit is paid: mark it settled and give the held share to the barber.
create or replace function credit_settle(p_tx uuid, p_by text) returns numeric
language plpgsql security definer set search_path = public as $$
declare
  t   transactions;
  b   barbers;
  amt numeric;
begin
  select * into t from transactions where id = p_tx and is_credit = true for update;
  if not found or t.credit_settled_at is not null then raise exception 'NOT_FOUND'; end if;
  amt := coalesce(t.credit_held, 0);
  update transactions set credit_settled_at = now(), credit_settled_by = p_by, credit_held = 0 where id = t.id;
  if amt > 0 then
    select * into b from barbers where id = t.barber_id for update;
    update barbers set wallet_balance = b.wallet_balance + amt where id = b.id;
    insert into wallet_adjustments (barber_id, branch_id, type, amount, balance_after, reason, transaction_id, created_by)
    values (b.id, b.branch_id, 'credit_paid', amt, b.wallet_balance + amt, 'نوار تخلص: ' || coalesce(t.client_name, ''), t.id, coalesce(p_by, 'system'));
  end if;
  return amt;
end $$;

revoke execute on function credit_hold(uuid)         from public, anon, authenticated;
revoke execute on function credit_settle(uuid, text) from public, anon, authenticated;
grant execute on function credit_hold(uuid)         to service_role;
grant execute on function credit_settle(uuid, text) to service_role;

notify pgrst, 'reload schema';
