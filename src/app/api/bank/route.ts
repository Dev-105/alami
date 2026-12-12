import { handler, HttpError, numv, ok, requireBankCtx, str } from '@/lib/server/http';
import { getBarber, getBranch, today } from '@/lib/server/data';
import { refundLate } from '@/lib/server/attendance';
import { messages, notify } from '@/lib/server/push';
import { db, must } from '@/lib/server/supabase';
import { addDays, dowOf, zonedTime } from '@/lib/time';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 40;

/** The barber's bank: balance, totals of this week / this month, movements, transfers. */
export const GET = handler(async (req: Request) => {
  const { id, byOwner } = await requireBankCtx();
  const before = str(new URL(req.url).searchParams.get('before'), 40);
  let q = db().from('bank_movements').select('*').eq('barber_id', id).order('created_at', { ascending: false }).limit(PAGE + 1);
  if (before && !Number.isNaN(Date.parse(before))) {
    const r = await q.lt('created_at', before);
    if (r.error) throw new HttpError(503, 'MIGRATION_016_REQUIRED');
    return ok({ movements: r.data.slice(0, PAGE), more: r.data.length > PAGE });
  }
  await refundLate(); // a late hold that is due shows as given back
  const d = today();
  const me = await getBarber(id);
  const [branch, moves, sum, others, due] = await Promise.all([
    getBranch(me.branch_id),
    q,
    db().rpc('bank_summary', {
      p_barber: id,
      p_day: zonedTime(d, 0).toISOString(),
      p_week: zonedTime(addDays(d, -((dowOf(d) + 6) % 7)), 0).toISOString(), // Monday
      p_month: zonedTime(`${d.slice(0, 8)}01`, 0).toISOString(),
    }),
    db().from('barbers').select('id,display_name,branch:branches(name)').eq('is_active', true).eq('is_frozen', false).neq('id', id).order('display_name'),
    db().from('bank_transfers').select('id,amount,created_at').eq('from_barber', id).eq('status', 'due').order('created_at', { ascending: false }),
  ]);
  if (moves.error || sum.error || due.error) throw new HttpError(503, 'MIGRATION_016_REQUIRED');
  return ok({
    serverNow: Date.now(),
    ownerMode: byOwner,
    name: me.display_name,
    chair: me.chair_number,
    salon: branch.name,
    balance: Number(me.wallet_balance),
    savings: Number(me.saved_rollover_balance),
    payoutMode: me.payout_mode ?? 'daily',
    totals: sum.data,
    movements: moves.data.slice(0, PAGE),
    more: moves.data.length > PAGE,
    barbers: must(others),
    due: due.data,
  });
});

/** Transfer: { key, to: barberId | 'owner', amount?, reason? }. `key` makes a retry harmless. */
export const POST = handler(async (req: Request) => {
  const { id, byOwner } = await requireBankCtx();
  if (byOwner) throw new HttpError(403, 'BANK_BARBER_ONLY'); // the owner never moves a barber's money as him
  const body = await req.json().catch(() => ({}));
  const key = str(body.key, 40);
  const to = str(body.to, 64);
  const toOwner = to === 'owner';
  if (!UUID.test(key) || (!toOwner && !UUID.test(to))) throw new HttpError(400, 'BAD_REQUEST');
  const amount = toOwner ? 0 : numv(body.amount);
  if (!toOwner && !(amount > 0)) throw new HttpError(400, 'INVALID_AMOUNT');
  const reason = str(body.reason, 200);
  const r = await db().rpc('bank_transfer', { p_key: key, p_from: id, p_to: toOwner ? null : to, p_amount: amount, p_reason: reason || null });
  if (r.error && /bank_transfer/.test(r.error.message)) throw new HttpError(503, 'MIGRATION_016_REQUIRED');
  const t = must(r) as { id: string; amount: number };
  const me = await getBarber(id);
  if (toOwner) await notify({ owner: true }, messages.handover(me.display_name, Number(t.amount)), `handover:${t.id}`);
  else await notify({ barberId: to }, messages.transferIn(me.display_name, Number(t.amount), reason), `transfer:${t.id}`);
  return ok({ ok: true, amount: Number(t.amount) });
});
