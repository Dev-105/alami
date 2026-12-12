-- =====================================================================
--  Alami – migration 016
--   · barbers.work_start / work_end / work_days : each barber's own working hours
--     (empty = the salon's hours, every day) · extra_work_date = works on his weekly day off
--   · queue_tickets.auto_closed : turn closed by the app (barber forgot Start / Finish)
--   · attendance      : one check-in per barber per day (late = small hold that is given
--                       back the same day, early = small bonus that is kept)
--   · bank_movements  : permanent copy of every wallet movement (survives the monthly reset)
--   · bank_transfers  : barber → barber, or barber → owner (balance to hand over in cash)
--  Safe to run more than once.
-- =====================================================================

alter table barbers add column if not exists work_start      time;
alter table barbers add column if not exists work_end        time;
alter table barbers add column if not exists work_days       int[];
alter table barbers add column if not exists extra_work_date date;

alter table queue_tickets add column if not exists auto_closed boolean not null default false;

alter table wallet_adjustments drop constraint if exists wallet_adjustments_type_check;
alter table wallet_adjustments add constraint wallet_adjustments_type_check check (type in (
  'commission','price_edit','deduction','full_payout','partial_payout',
  'rollover_save','rollover_release','bonus','reimbursement','credit_hold','credit_paid',
  'late_hold','late_refund','early_bonus',
  'transfer_out','transfer_in','owner_handover','handover_return'));

-- ---------------------------------------------------------------- attendance
create table if not exists attendance (
  id             uuid primary key default gen_random_uuid(),
  barber_id      uuid not null references barbers(id) on delete cascade,
  branch_id      uuid not null references branches(id) on delete cascade,
  work_date      date not null,
  scheduled_at   timestamptz not null,
  check_in_at    timestamptz not null,
  minutes        int  not null default 0,        -- > 0 late, < 0 early
  kind           text not null check (kind in ('on_time','late','early')),
  amount         numeric(10,2) not null default 0 check (amount >= 0),
  refund_due_at  timestamptz,                    -- late only: given back at this time at the latest
  refunded_at    timestamptz,
  created_at     timestamptz not null default now(),
  unique (barber_id, work_date)
);
create index if not exists attendance_refund_idx on attendance(refund_due_at) where kind = 'late' and refunded_at is null;
alter table attendance enable row level security;
grant all privileges on attendance to service_role;

-- One check-in per day: a second call changes nothing (returns false).
create or replace function attendance_check_in(
  p_barber uuid, p_date date, p_scheduled timestamptz, p_in timestamptz,
  p_kind text, p_minutes int, p_amount numeric, p_refund_due timestamptz
) returns boolean language plpgsql security definer set search_path = public as $$
declare
  b     barbers;
  v_id  uuid;
  v_eff numeric;
begin
  select * into b from barbers where id = p_barber for update;
  if not found then raise exception 'BARBER_NOT_FOUND'; end if;
  insert into attendance (barber_id, branch_id, work_date, scheduled_at, check_in_at, minutes, kind, amount, refund_due_at)
  values (b.id, b.branch_id, p_date, p_scheduled, p_in, p_minutes, p_kind, coalesce(p_amount, 0),
          case when p_kind = 'late' then p_refund_due end)
  on conflict (barber_id, work_date) do nothing
  returning id into v_id;
  if v_id is null then return false; end if;
  if coalesce(p_amount, 0) > 0 and p_kind in ('late','early') then
    v_eff := case when p_kind = 'late' then -p_amount else p_amount end;
    update barbers set wallet_balance = wallet_balance + v_eff where id = b.id;
    insert into wallet_adjustments (barber_id, branch_id, type, amount, balance_after, reason, created_by, business_date)
    values (b.id, b.branch_id, case when p_kind = 'late' then 'late_hold' else 'early_bonus' end,
            v_eff, b.wallet_balance + v_eff, abs(p_minutes) || ' min', 'system', p_date);
  end if;
  return true;
end $$;

-- Give back the late holds that are due (or all of one barber's: p_force when he closes his chair).
create or replace function attendance_refund(p_barber uuid default null, p_force boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare
  a     attendance;
  v_bal numeric;
  n     int := 0;
begin
  for a in select * from attendance
            where kind = 'late' and refunded_at is null and amount > 0
              and (p_barber is null or barber_id = p_barber)
              and (p_force or refund_due_at <= now())
            order by barber_id for update skip locked
  loop
    update attendance set refunded_at = now() where id = a.id;
    update barbers set wallet_balance = wallet_balance + a.amount where id = a.barber_id returning wallet_balance into v_bal;
    insert into wallet_adjustments (barber_id, branch_id, type, amount, balance_after, reason, created_by, business_date)
    values (a.barber_id, a.branch_id, 'late_refund', a.amount, v_bal, null, 'system', a.work_date);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------- bank
create table if not exists bank_movements (
  id              uuid primary key,
  barber_id       uuid not null references barbers(id) on delete cascade,
  type            text not null,
  amount          numeric(12,2) not null,
  savings_delta   numeric(12,2) not null default 0,
  balance_after   numeric(12,2) not null,
  reason          text,
  transaction_id  uuid,                           -- no FK: details are cleared monthly, this stays
  created_at      timestamptz not null default now()
);
create index if not exists bank_movements_barber_idx on bank_movements(barber_id, created_at desc);
alter table bank_movements enable row level security;
grant all privileges on bank_movements to service_role;

create or replace function _bank_mirror() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into bank_movements (id, barber_id, type, amount, savings_delta, balance_after, reason, transaction_id, created_at)
  values (new.id, new.barber_id, new.type, new.amount, new.savings_delta, new.balance_after, new.reason, new.transaction_id, new.created_at)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists bank_mirror on wallet_adjustments;
create trigger bank_mirror after insert on wallet_adjustments for each row execute function _bank_mirror();

insert into bank_movements (id, barber_id, type, amount, savings_delta, balance_after, reason, transaction_id, created_at)
select id, barber_id, type, amount, savings_delta, balance_after, reason, transaction_id, created_at from wallet_adjustments
on conflict (id) do nothing;

create table if not exists bank_transfers (
  id            uuid primary key default gen_random_uuid(),
  request_key   uuid not null unique,             -- sent by the phone: a double tap never pays twice
  from_barber   uuid not null references barbers(id) on delete cascade,
  to_barber     uuid references barbers(id) on delete cascade,   -- null = the owner
  amount        numeric(12,2) not null check (amount > 0),
  reason        text,
  status        text not null default 'done' check (status in ('done','due','paid','returned')),
  created_at    timestamptz not null default now(),
  resolved_at   timestamptz
);
create index if not exists bank_transfers_due_idx on bank_transfers(status, created_at desc);
alter table bank_transfers enable row level security;
grant all privileges on bank_transfers to service_role;

-- p_to = a barber → the amount moves now.  p_to = null → the owner: the WHOLE balance leaves the
-- bank (0 DH) and waits as 'due' (cash to hand over). It is never written as salon income.
create or replace function bank_transfer(p_key uuid, p_from uuid, p_to uuid, p_amount numeric, p_reason text)
returns bank_transfers language plpgsql security definer set search_path = public as $$
declare
  f     barbers;
  o     barbers;
  r     bank_transfers;
  v_amt numeric := round(coalesce(p_amount, 0), 2);
  v_why text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if p_from = p_to then raise exception 'INVALID_AMOUNT'; end if;
  perform 1 from barbers where id in (p_from, p_to) order by id for update;   -- fixed order: no deadlock
  select * into r from bank_transfers where request_key = p_key;
  if found then
    if r.from_barber <> p_from then raise exception 'INVALID_TYPE'; end if;
    return r;
  end if;
  select * into f from barbers where id = p_from;
  if not found then raise exception 'BARBER_NOT_FOUND'; end if;

  if p_to is null then
    v_amt := f.wallet_balance;
    if v_amt <= 0 then raise exception 'NOTHING_TO_PAY'; end if;
  else
    select * into o from barbers where id = p_to and is_active and not is_frozen;
    if not found then raise exception 'BARBER_NOT_FOUND'; end if;
    if v_amt <= 0 then raise exception 'INVALID_AMOUNT'; end if;
    if v_why is null then raise exception 'REASON_REQUIRED'; end if;
    if v_amt > f.wallet_balance then raise exception 'AMOUNT_EXCEEDS_BALANCE'; end if;
  end if;

  insert into bank_transfers (request_key, from_barber, to_barber, amount, reason, status)
  values (p_key, p_from, p_to, v_amt, v_why, case when p_to is null then 'due' else 'done' end)
  returning * into r;

  update barbers set wallet_balance = wallet_balance - v_amt where id = f.id;
  insert into wallet_adjustments (barber_id, branch_id, type, amount, balance_after, reason, created_by)
  values (f.id, f.branch_id, case when p_to is null then 'owner_handover' else 'transfer_out' end,
          -v_amt, f.wallet_balance - v_amt,
          case when p_to is null then v_why else o.display_name || ' · ' || v_why end, 'barber');

  if p_to is not null then
    update barbers set wallet_balance = wallet_balance + v_amt where id = o.id;
    insert into wallet_adjustments (barber_id, branch_id, type, amount, balance_after, reason, created_by)
    values (o.id, o.branch_id, 'transfer_in', v_amt, o.wallet_balance + v_amt, f.display_name || ' · ' || v_why, 'barber');
  end if;
  return r;
end $$;

-- Owner: cash handed over ('paid'), or send the balance back to the barber ('returned').
create or replace function bank_handover_resolve(p_id uuid, p_status text)
returns bank_transfers language plpgsql security definer set search_path = public as $$
declare
  r bank_transfers;
  b barbers;
begin
  if p_status not in ('paid','returned') then raise exception 'INVALID_TYPE'; end if;
  select * into r from bank_transfers where id = p_id for update;
  if not found or r.to_barber is not null or r.status <> 'due' then raise exception 'NOTHING_TO_PAY'; end if;
  update bank_transfers set status = p_status, resolved_at = now() where id = r.id returning * into r;
  if p_status = 'returned' then
    select * into b from barbers where id = r.from_barber for update;
    update barbers set wallet_balance = wallet_balance + r.amount where id = b.id;
    insert into wallet_adjustments (barber_id, branch_id, type, amount, balance_after, reason, created_by)
    values (b.id, b.branch_id, 'handover_return', r.amount, b.wallet_balance + r.amount, r.reason, 'owner');
  end if;
  return r;
end $$;

-- Totals since the daily reset (08:00), this week and this month.
create or replace function bank_summary(p_barber uuid, p_day timestamptz, p_week timestamptz, p_month timestamptz)
returns jsonb language sql stable security definer set search_path = public as $$
  with m as (
    select created_at, amount,
           type in ('commission','price_edit','credit_hold','credit_paid','bonus','reimbursement',
                    'early_bonus','late_hold','late_refund','transfer_in') as is_in,
           type in ('deduction','full_payout','partial_payout','transfer_out','owner_handover','handover_return') as is_out
      from bank_movements
     where barber_id = p_barber and created_at >= least(p_day, p_week, p_month)
  )
  select jsonb_build_object(
    'dayIn',    coalesce(sum(amount)  filter (where is_in  and created_at >= p_day), 0),
    'dayOut',   coalesce(sum(-amount) filter (where is_out and created_at >= p_day), 0),
    'weekIn',   coalesce(sum(amount)  filter (where is_in  and created_at >= p_week), 0),
    'weekOut',  coalesce(sum(-amount) filter (where is_out and created_at >= p_week), 0),
    'monthIn',  coalesce(sum(amount)  filter (where is_in  and created_at >= p_month), 0),
    'monthOut', coalesce(sum(-amount) filter (where is_out and created_at >= p_month), 0))
  from m;
$$;

revoke execute on function attendance_check_in(uuid, date, timestamptz, timestamptz, text, int, numeric, timestamptz) from public, anon, authenticated;
revoke execute on function attendance_refund(uuid, boolean)                            from public, anon, authenticated;
revoke execute on function _bank_mirror()                                              from public, anon, authenticated;
revoke execute on function bank_transfer(uuid, uuid, uuid, numeric, text)              from public, anon, authenticated;
revoke execute on function bank_handover_resolve(uuid, text)                           from public, anon, authenticated;
revoke execute on function bank_summary(uuid, timestamptz, timestamptz, timestamptz)   from public, anon, authenticated;
grant execute on function attendance_check_in(uuid, date, timestamptz, timestamptz, text, int, numeric, timestamptz) to service_role;
grant execute on function attendance_refund(uuid, boolean)                             to service_role;
grant execute on function bank_transfer(uuid, uuid, uuid, numeric, text)               to service_role;
grant execute on function bank_handover_resolve(uuid, text)                            to service_role;
grant execute on function bank_summary(uuid, timestamptz, timestamptz, timestamptz)    to service_role;

notify pgrst, 'reload schema';
