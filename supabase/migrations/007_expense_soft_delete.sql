-- =====================================================================
--  Alami – migration 007: soft-deleted expenses + who entered an expense
--  Deleted expenses stay visible (faded) in the logs but never count in any
--  total, balance or monthly archive.
--  Safe to re-run, keeps data.  Supabase → SQL Editor → paste → Run
-- =====================================================================

alter table shop_expenses add column if not exists created_by text not null default 'owner';
alter table shop_expenses add column if not exists deleted_at timestamptz;

-- existing rows entered by barbers from their screen (paid from pocket / shop cash with a barber)
update shop_expenses set created_by = 'barber' where barber_id is not null and created_by = 'owner' and paid_by = 'barber_pocket';

-- Monthly archive: ignore deleted expenses
create or replace function archive_and_reset_month(p_branch_id uuid, p_year int, p_month int)
returns monthly_archive_summaries language plpgsql security definer set search_path = public as $$
declare
  v_from date := make_date(p_year, p_month, 1);
  v_to   date := (make_date(p_year, p_month, 1) + interval '1 month')::date;
  v_cnt int; v_rev numeric; v_comm numeric; v_shop numeric; v_tip numeric; v_bonus numeric; v_exp numeric;
  v_break jsonb;
  r monthly_archive_summaries;
begin
  select count(*), coalesce(sum(final_price),0), coalesce(sum(commission_amount),0),
         coalesce(sum(shop_share_amount),0), coalesce(sum(baksheesh_amount),0), coalesce(sum(bonus_amount),0)
    into v_cnt, v_rev, v_comm, v_shop, v_tip, v_bonus
    from transactions
   where branch_id = p_branch_id and business_date >= v_from and business_date < v_to;

  select coalesce(sum(amount),0) into v_exp
    from shop_expenses
   where branch_id = p_branch_id and expense_date >= v_from and expense_date < v_to
     and deleted_at is null;   -- deleted expenses never count

  select coalesce(jsonb_agg(x), '[]'::jsonb) into v_break from (
    select t.barber_id, b.display_name, count(*) as count,
           sum(t.final_price) as revenue, sum(t.commission_amount) as commission,
           sum(t.baksheesh_amount) as baksheesh, sum(t.bonus_amount) as bonus
      from transactions t join barbers b on b.id = t.barber_id
     where t.branch_id = p_branch_id and t.business_date >= v_from and t.business_date < v_to
     group by t.barber_id, b.display_name
  ) x;

  insert into monthly_archive_summaries as m (branch_id, year, month, transactions_count, total_revenue,
      total_commission, total_shop_share, total_baksheesh, total_bonus, total_expenses, net_profit, barber_breakdown)
  values (p_branch_id, p_year, p_month, v_cnt, v_rev, v_comm, v_shop, v_tip, v_bonus, v_exp,
          v_shop - v_exp - v_bonus, v_break)
  on conflict (branch_id, year, month) do update set
      transactions_count = m.transactions_count + excluded.transactions_count,
      total_revenue      = m.total_revenue      + excluded.total_revenue,
      total_commission   = m.total_commission   + excluded.total_commission,
      total_shop_share   = m.total_shop_share   + excluded.total_shop_share,
      total_baksheesh    = m.total_baksheesh    + excluded.total_baksheesh,
      total_bonus        = m.total_bonus        + excluded.total_bonus,
      total_expenses     = m.total_expenses     + excluded.total_expenses,
      net_profit         = m.net_profit         + excluded.net_profit,
      barber_breakdown   = m.barber_breakdown   || excluded.barber_breakdown,
      archived_at        = now()
  returning * into r;

  delete from transactions        where branch_id = p_branch_id and business_date >= v_from and business_date < v_to;
  delete from shop_expenses       where branch_id = p_branch_id and expense_date  >= v_from and expense_date  < v_to;
  delete from wallet_adjustments  where branch_id = p_branch_id and business_date >= v_from and business_date < v_to;
  delete from barber_bonus_pools  where branch_id = p_branch_id and pool_date     >= v_from and pool_date     < v_to;
  delete from queue_tickets       where branch_id = p_branch_id and service_date  >= v_from and service_date  < v_to
                                    and status in ('done','cancelled','no_show');
  return r;
end $$;

revoke execute on function archive_and_reset_month(uuid, int, int) from public, anon, authenticated;
grant execute on function archive_and_reset_month(uuid, int, int) to service_role;

notify pgrst, 'reload schema';
