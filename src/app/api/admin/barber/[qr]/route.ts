import { handler, HttpError, ok, requireAdmin } from '@/lib/server/http';
import { db, must } from '@/lib/server/supabase';
import { today } from '@/lib/server/data';
import { addDays } from '@/lib/time';

export const dynamic = 'force-dynamic';

/** Owner scanned a barber QR → wallet + today's / yesterday's report. */
export const GET = handler(async (req: Request, ctx: { params: Promise<{ qr: string }> }) => {
  await requireAdmin();
  const { qr } = await ctx.params;
  const which = new URL(req.url).searchParams.get('day') === 'yesterday' ? 'yesterday' : 'today';
  const date = which === 'yesterday' ? addDays(today(), -1) : today();

  const barber = must(
    await db()
      .from('barbers')
      .select('id,branch_id,display_name,chair_number,barber_qr_code,commission_rate,chair_status,is_present_today,is_active,is_frozen,wallet_balance,saved_rollover_balance,branch:branches(name)')
      .eq('barber_qr_code', qr)
      .maybeSingle(),
  ) as { id: string } | null;
  if (!barber) throw new HttpError(404, 'NOT_FOUND');

  const [tx, adj, exp, rule, pool, sib] = await Promise.all([
    db().from('transactions').select('*').eq('barber_id', barber.id).eq('business_date', date).order('created_at'),
    db().from('wallet_adjustments').select('*').eq('barber_id', barber.id).order('created_at', { ascending: false }).limit(30),
    db().from('shop_expenses').select('*').eq('barber_id', barber.id).eq('expense_date', date),
    db().from('barber_bonus_rules').select('*').eq('barber_id', barber.id).maybeSingle(),
    db().from('barber_bonus_pools').select('*').eq('barber_id', barber.id).eq('pool_date', date).maybeSingle(),
    // all barbers → quick switch between wallets without going back to the dashboard
    db().from('barbers').select('id,display_name,chair_number,barber_qr_code,wallet_balance,branch_id').eq('is_active', true).order('branch_id').order('chair_number'),
  ]);
  return ok({
    date,
    which,
    barber,
    transactions: must(tx),
    ledger: must(adj),
    expenses: (must(exp) as { deleted_at?: string | null }[]).filter((x) => !x.deleted_at),
    bonusRule: rule.error ? null : rule.data,
    bonusPool: pool.error ? null : pool.data,
    siblings: sib.error ? [] : sib.data,
  });
});
