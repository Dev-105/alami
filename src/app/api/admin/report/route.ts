import { handler, HttpError, ok, requireAdmin } from '@/lib/server/http';
import { db, must } from '@/lib/server/supabase';

export const dynamic = 'force-dynamic';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Detailed rows for a date range (+ archives of the year for annual totals). */
export const GET = handler(async (req: Request) => {
  await requireAdmin();
  const sp = new URL(req.url).searchParams;
  const from = sp.get('from') || '';
  const to = sp.get('to') || '';
  const branchId = sp.get('branchId');
  if (!DATE_RE.test(from) || !DATE_RE.test(to)) throw new HttpError(400, 'BAD_REQUEST');

  let tx = db().from('transactions').select('*').gte('business_date', from).lte('business_date', to).order('created_at');
  let ex = db().from('shop_expenses').select('*').gte('expense_date', from).lte('expense_date', to).order('expense_date');
  let wa = db().from('wallet_adjustments').select('*').gte('business_date', from).lte('business_date', to).order('created_at');
  let ar = db().from('monthly_archive_summaries').select('*').gte('year', Number(from.slice(0, 4))).lte('year', Number(to.slice(0, 4)));
  // merged expenses (owner setting): expenses always cover ALL salons, revenue stays per salon
  const st = await db().from('app_settings').select('value').eq('key', 'merge_expenses').maybeSingle();
  const merged = !st.error && st.data?.value === true;
  if (branchId) {
    tx = tx.eq('branch_id', branchId);
    if (!merged) ex = ex.eq('branch_id', branchId);
    wa = wa.eq('branch_id', branchId);
    ar = ar.eq('branch_id', branchId);
  }
  let pl = db().from('transaction_price_logs').select('*').gte('business_date', from).lte('business_date', to).order('created_at');
  if (branchId) pl = pl.eq('branch_id', branchId);
  const [a, b, c, d, e] = await Promise.all([tx.limit(10000), ex.limit(5000), wa.limit(10000), ar, pl.limit(10000)]);
  // Deleted expenses are returned apart: shown faded in the log, never part of any total.
  let allExp = must(b) as { deleted_at?: string | null; is_shared?: boolean }[];
  // not merged + one salon: an "all salons" expense belongs to no single salon
  if (branchId && !merged) allExp = allExp.filter((x) => !x.is_shared);
  const base = {
    transactions: must(a),
    expenses: allExp.filter((x) => !x.deleted_at),
    deletedExpenses: allExp.filter((x) => !!x.deleted_at),
    walletAdjustments: must(c),
    archives: must(d),
    priceLogs: e.error ? [] : e.data,
    mergedExpenses: merged,
  };
  if (sp.get('detail') !== '1') return ok(base);

  // Excel export: also the full queue log (completed / cancelled / expired grace…) and bonus pools
  let tk = db().from('queue_tickets').select('*').gte('service_date', from).lte('service_date', to).order('created_at');
  let bp = db().from('barber_bonus_pools').select('*').gte('pool_date', from).lte('pool_date', to);
  if (branchId) {
    tk = tk.eq('branch_id', branchId);
    bp = bp.eq('branch_id', branchId);
  }
  const [t, p] = await Promise.all([tk.limit(10000), bp]);
  return ok({ ...base, tickets: must(t), bonusPools: p.error ? [] : p.data });
});
