-- =====================================================================
--  Alami – migration 018  (run after 017)
--   · the bank has its own sign-in: ID + password given by the owner
--     (until he sets them, the barber's name + his usual PIN work)
--   · 5 wrong passwords → that account waits 5 minutes
--   · payout_mode: how the barber is paid (daily / weekly / monthly)
--  Safe to run more than once.
-- =====================================================================
alter table barbers add column if not exists bank_login        text;
alter table barbers add column if not exists bank_pin_hash     text;
alter table barbers add column if not exists bank_version      int not null default 1;   -- bump → signed out of the bank everywhere
alter table barbers add column if not exists bank_fails        int not null default 0;
alter table barbers add column if not exists bank_locked_until timestamptz;
alter table barbers add column if not exists payout_mode       text not null default 'daily';
alter table barbers drop constraint if exists barbers_payout_mode_check;
alter table barbers add constraint barbers_payout_mode_check check (payout_mode in ('daily','weekly','monthly'));
create unique index if not exists barbers_bank_login_key on barbers (lower(bank_login)) where bank_login is not null;

-- { id, name, v, bv } when right · { locked: true } after too many tries · null when wrong
create or replace function bank_login_verify(p_login text, p_pass text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  b        barbers;
  v_login  text := lower(trim(coalesce(p_login, '')));
  v_locked boolean := false;
begin
  if v_login = '' or coalesce(p_pass, '') = '' then return null; end if;
  for b in
    select * from barbers
     where is_active and not is_frozen
       and (lower(bank_login) = v_login or lower(trim(display_name)) = v_login)
     order by (lower(bank_login) = v_login) desc nulls last, created_at
     for update
  loop
    if b.bank_locked_until > now() then
      v_locked := true;
      continue;
    end if;
    if coalesce(b.bank_pin_hash, b.pin_hash) = extensions.crypt(p_pass, coalesce(b.bank_pin_hash, b.pin_hash)) then
      update barbers set bank_fails = 0, bank_locked_until = null where id = b.id;
      return jsonb_build_object('id', b.id, 'name', b.display_name, 'v', b.session_version, 'bv', b.bank_version);
    end if;
    update barbers
       set bank_fails        = case when b.bank_fails >= 4 then 0 else b.bank_fails + 1 end,
           bank_locked_until = case when b.bank_fails >= 4 then now() + interval '5 minutes' end
     where id = b.id;
  end loop;
  return case when v_locked then jsonb_build_object('locked', true) end;
end $$;

-- new bank password: signs the barber out of the bank on every device
create or replace function set_bank_password(p_barber uuid, p_pass text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_pass is null or length(p_pass) < 4 then raise exception 'PIN_TOO_SHORT'; end if;
  update barbers
     set bank_pin_hash = extensions.crypt(p_pass, extensions.gen_salt('bf')),
         bank_version = bank_version + 1, bank_fails = 0, bank_locked_until = null
   where id = p_barber;
end $$;

revoke execute on function bank_login_verify(text, text) from public, anon, authenticated;
revoke execute on function set_bank_password(uuid, text)  from public, anon, authenticated;
grant execute on function bank_login_verify(text, text) to service_role;
grant execute on function set_bank_password(uuid, text)  to service_role;

notify pgrst, 'reload schema';
