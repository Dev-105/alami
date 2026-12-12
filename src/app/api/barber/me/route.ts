import { handler, ok, requireBarberCtx } from '@/lib/server/http';
import { after } from 'next/server';
import { sweep } from '@/lib/server/autoflow';
import { getFeatures } from '@/lib/server/features';
import { punctuality, todayAttendance } from '@/lib/server/attendance';
import { db, must } from '@/lib/server/supabase';
import { counterStart, getBarber, getBranch, getBranchCatalog, intakeCutoff, loadBarberDay, queueHead, serveBlock, today, tomorrow, toPublicDay } from '@/lib/server/data';
import { offerActiveAt, offerValidOn } from '@/lib/schedule';
import { minutesOfDay } from '@/lib/time';
import { alamiConfig } from '@/config/alami.config';
import type { Transaction, WalletAdjustment } from '@/lib/types';

export const dynamic = 'force-dynamic';

/**
 * Everything the barber dashboard needs (client names included – barber only).
 * Money is shown as ONE "payout" per service: commission split %, hidden bonus
 * and tips are never sent to the barber.
 */
export const GET = handler(async () => {
  const { id, byOwner } = await requireBarberCtx();
  const barber = await getBarber(id);
  const branch = await getBranch(barber.branch_id);
  const date = today();
  after(() => sweep());
  const [features, att, closedByApp] = await Promise.all([
    getFeatures(),
    todayAttendance(id),
    db().from('queue_tickets').select('id,client_name,queue_number,status,expected_price').eq('barber_id', id).eq('service_date', date).eq('auto_closed', true).in('status', ['no_show', 'done']),
  ]);
  const since = counterStart();
  const [dayMoves, day, tmr, reqs, catalog, txs, expenses, ledger, credits, moves] = await Promise.all([
    // what he earned since 08:00 (transfers, payouts and savings are bank matters)
    db().from('bank_movements').select('amount').eq('barber_id', id).gte('created_at', new Date(since).toISOString()).in('type', ['commission', 'price_edit', 'credit_hold', 'credit_paid', 'bonus', 'early_bonus', 'late_hold', 'late_refund']),
    loadBarberDay(barber, branch, date),
    loadBarberDay(barber, branch, tomorrow()),
    db().from('queue_tickets').select('*').eq('barber_id', id).eq('status', 'requested').gte('service_date', date).order('created_at'),
    getBranchCatalog(branch.id),
    db().from('transactions').select('*').eq('barber_id', id).eq('business_date', date).order('created_at', { ascending: false }),
    db().from('shop_expenses').select('*').eq('branch_id', branch.id).eq('expense_date', date).order('created_at', { ascending: false }),
    db().from('wallet_adjustments').select('*').eq('barber_id', id).order('created_at', { ascending: false }).limit(60),
    // credits ("نوار") of this barber not paid yet (migration 013)
    db().from('transactions').select('id,client_name,credit_phone,final_price,description,business_date,created_at').eq('barber_id', id).eq('is_credit', true).is('credit_settled_at', null).order('created_at', { ascending: false }),
    // products wallet of the salon (migration 013)
    db().from('product_moves').select('*').eq('branch_id', barber.branch_id).order('created_at', { ascending: false }).limit(500),
  ]);
  const pub = toPublicDay(day);
  const names = Object.fromEntries(day.tickets.map((t) => [t.id, t.client_name]));
  const nowMin = minutesOfDay();
  const closingThreshold = day.closeAt - alamiConfig.timing.closingAlertMinutes * 60_000;

  const transactions = (must(txs) as Transaction[]).map((x) => ({
    id: x.id,
    client_name: x.client_name,
    description: x.description,
    expected_price: x.expected_price,
    final_price: x.final_price,
    payout: Math.round((Number(x.commission_amount) + Number(x.bonus_amount ?? 0) + Number(x.baksheesh_amount ?? 0)) * 100) / 100,
    discrepancy_type: x.discrepancy_type,
    discrepancy_reason: x.discrepancy_reason,
    business_date: x.business_date,
    created_at: x.created_at,
  }));

  // Merge rows of the same service (commission + later bonus top-up) into one line.
  const merged: Pick<WalletAdjustment, 'id' | 'type' | 'amount' | 'balance_after' | 'reason' | 'business_date' | 'created_at'>[] = [];
  const byTx = new Map<string, (typeof merged)[number]>();
  for (const r of [...(must(ledger) as (WalletAdjustment & { transaction_id: string | null })[])].reverse()) {
    const type = r.type === 'commission' || r.type === 'price_edit' ? 'service' : r.type;
    const row = { id: r.id, type, amount: Number(r.amount), balance_after: Number(r.balance_after), reason: r.reason, business_date: r.business_date, created_at: r.created_at };
    const prev = r.transaction_id && type === 'service' ? byTx.get(r.transaction_id) : undefined;
    if (prev) {
      prev.amount = Math.round((prev.amount + row.amount) * 100) / 100;
      prev.balance_after = row.balance_after;
    } else {
      merged.push(row);
      if (r.transaction_id && type === 'service') byTx.set(r.transaction_id, row);
    }
  }
  merged.reverse();

  const { commission_rate: _hidden, ...publicBarber } = barber;
  void _hidden;

  return ok({
    serverNow: Date.now(),
    /** true = the owner is working as this barber (owner work mode). */
    ownerMode: byOwner,
    features,
    attendance: features.attendance
      ? {
          today: att ? { kind: att.kind, minutes: att.minutes, amount: Number(att.amount), refunded: !!att.refunded_at, refundAt: att.refund_due_at } : null,
          startAt: day.openAt,
          // before he checks in: would it be early / on time / late right now?
          now: punctuality(Date.now(), day.openAt),
          canCheckIn: !att && !day.dayOff && Date.now() >= day.openAt - alamiConfig.attendance.checkInOpensHours * 3_600_000 && Date.now() < day.closeAt,
        }
      : null,
    /** turns closed by the app today (forgotten "بدا" / "سالا") */
    autoClosed: closedByApp.error ? [] : closedByApp.data,
    graceMinutes: barber.grace_minutes ?? alamiConfig.timing.graceMinutes,
    graceOptions: alamiConfig.timing.graceOptions,
    barber: publicBarber,
    /** today's counter: back to 0 at 08:00, whatever is still in the bank */
    counter: dayMoves.error
      ? null
      : { since, amount: Math.round((dayMoves.data as { amount: number }[]).reduce((a, m) => a + Number(m.amount), 0) * 100) / 100, mode: barber.payout_mode ?? 'daily' },
    branch: { id: branch.id, name: branch.name, slug: branch.slug, open_time: branch.open_time, close_time: branch.close_time },
    day: pub,
    tickets: day.tickets,
    names,
    rules: day.rules,
    daysOff: day.daysOff,
    dayOff: day.dayOff ?? null,
    intakeCutoff: intakeCutoff(day),
    // Why calling / walk-ins are blocked right now (null = allowed) + the only client that may be called/started
    serveBlock: { call: serveBlock(day, branch, 'call'), walkin: serveBlock(day, branch, 'walkin') },
    headId: queueHead(day)?.id ?? null,
    closingAlert: day.est.ordered.length > 0 && day.est.queueEndsAt >= closingThreshold,
    queueEndsAt: day.est.queueEndsAt,
    services: catalog.services,
    offers: catalog.offers.filter((o) => offerValidOn(o, date)).map((o) => ({ ...o, activeNow: offerActiveAt(o, date, nowMin) })),
    transactions,
    // Barber scope: only their own expenses (owner work mode: the salon's shared list); never deleted ones
    expenses: (must(expenses) as { barber_id: string | null; deleted_at?: string | null; created_by?: string }[]).filter(
      (e) => !e.deleted_at && (byOwner ? true : e.barber_id === id),
    ),
    // After-hours requests waiting for this barber's approval
    requests: reqs.error ? [] : reqs.data,
    credits: credits.error ? [] : credits.data,
    products: moves.error
      ? null
      : {
          // removed entries (struck through) never count
          balance: Math.round((moves.data as { kind: string; amount: number; deleted_at?: string | null }[]).filter((m) => !m.deleted_at).reduce((a, m) => a + (m.kind === 'sale' ? 1 : -1) * Number(m.amount), 0) * 100) / 100,
          moves: (moves.data as unknown[]).slice(0, 30),
        },
    // Tomorrow's customers in order with estimated times (bookings + approved requests)
    tomorrow: {
      date: tmr.date,
      dayOff: tmr.dayOff ?? null,
      openAt: tmr.openAt,
      tickets: tmr.est.ordered
        .map((tid) => {
          const t = tmr.tickets.find((x) => x.id === tid);
          const e = tmr.est.estimates[tid];
          return t && e ? { ...t, startAt: e.startAt, endAt: e.endAt } : null;
        })
        .filter(Boolean),
    },
    ledger: merged.slice(0, 40),
  });
});
