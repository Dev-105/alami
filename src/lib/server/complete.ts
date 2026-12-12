import { alamiConfig } from '@/config/alami.config';
import { prizeMath } from '@/lib/prize';
import type { QueueTicket } from '@/lib/types';
import { getBarber, getBranchCatalog, priceAndDuration, recalcBarber } from './data';
import { getFeatures } from './features';
import { HttpError } from './http';
import { applyCoins, ensureCustomer } from './loyalty';
import { messages, notify } from './push';
import { notifyQueueProgress } from './pushEvents';
import { db, must } from './supabase';

export interface CompleteInput {
  serviceIds?: string[];
  /** undefined = what the customer chose */
  offerId?: string | null;
  /** money actually taken; undefined = the normal price (minus the game prize) */
  collected?: number;
  prizeApplied: boolean;
  credit?: boolean;
  creditPhone?: string;
  reason?: string | null;
  byOwner?: boolean;
}

/**
 * Finish a turn: sale + barber's share, points, credit, prize cost, alerts.
 * Used by the barber's "سالا" button and by the automatic completion (autoflow.ts).
 */
export async function completeTicket(t: QueueTicket, input: CompleteInput): Promise<{ txId: string; price: number }> {
  const { services, offers } = await getBranchCatalog(t.branch_id);
  const pd = priceAndDuration(input.serviceIds ?? t.service_ids, input.offerId === undefined ? t.offer_id : input.offerId, services, offers);
  // A game prize applied at the chair: the customer pays less (`collected`), the service is
  // recorded at full value (commission unchanged) and the gift's worth goes to expenses.
  const prize = input.prizeApplied ? (t.game_reward ?? null) : null;
  const pm = prizeMath(prize, pd.price);
  const collected = input.collected ?? (pm ? pm.collect : pd.price);
  // Barbers no longer enter tips; the owner's hidden bonus pool is applied in SQL.
  if (!Number.isFinite(collected) || collected < 0) throw new HttpError(400, 'INVALID_AMOUNT');
  // credit ("نوار"): the customer pays later – check the columns exist BEFORE completing
  if (input.credit) {
    const probe = await db().from('transactions').select('is_credit').limit(1);
    if (probe.error) throw new HttpError(503, 'MIGRATION_013_REQUIRED');
    const probe15 = await db().from('transactions').select('credit_held').limit(1);
    if (probe15.error) throw new HttpError(503, 'MIGRATION_015_REQUIRED');
  }
  const finalPrice = Math.round((collected + (pm?.addBack ?? 0)) * 100) / 100;
  const txId = String(
    must(
      await db().rpc('complete_ticket', {
        p_ticket_id: t.id,
        p_service_ids: pd.serviceIds,
        p_offer_id: pd.offer?.id ?? null,
        p_description: pd.description || '—',
        p_expected: pd.price,
        p_final: finalPrice,
        p_baksheesh: 0,
        p_reason: input.reason || null,
        p_tip_to_wallet: alamiConfig.money.baksheeshToWallet,
      }),
    ),
  );
  await recalcBarber(t.barber_id);

  // +15 points after EVERY completed cut (on top of service and game points). A turn added by
  // the barber with a phone but no customer yet gets its customer here, so no visit is missed.
  if (alamiConfig.loyalty.visitCoins > 0 && (await getFeatures()).points) {
    let customerId = t.customer_id ?? null;
    if (!customerId && (t.client_phone || input.creditPhone)) {
      const c = await ensureCustomer(t.client_phone || input.creditPhone, t.client_name);
      if (c) {
        customerId = c.id;
        await db().from('queue_tickets').update({ customer_id: c.id }).eq('id', t.id);
      }
    }
    if (customerId) await applyCoins(customerId, alamiConfig.loyalty.visitCoins, 'visit', t.id, null).catch((e) => console.error('[alami] visit coins', e));
  }

  if (input.credit) {
    must(
      await db()
        .from('transactions')
        .update({ is_credit: true, credit_phone: input.creditPhone || t.client_phone || null })
        .eq('id', txId)
        .select('id'),
    );
    // credit ("نوار"): the barber gets nothing yet – his share is held until the credit is paid
    must(await db().rpc('credit_hold', { p_tx: txId }));
  }
  if (prize && pm && pm.worth > 0) {
    const row = {
      branch_id: t.branch_id,
      barber_id: null,
      description: `جائزة لعبة: ${prize.label} · ${t.client_name} (#${t.queue_number})`.slice(0, 120),
      category: 'loyalty',
      amount: pm.worth,
      paid_by: 'owner',
    };
    let ins = await db().from('shop_expenses').insert({ ...row, created_by: 'owner' }).select('id').single();
    if (ins.error && /created_by/.test(ins.error.message)) ins = await db().from('shop_expenses').insert(row).select('id').single();
    if (ins.error) console.error('[alami] prize expense', ins.error.message);
  }
  if (finalPrice < pd.price && !input.byOwner) {
    // owner sees discounts given at the chair
    const barber = await getBarber(t.barber_id);
    await notify({ owner: true }, messages.ownerDiscount(barber.display_name, pd.price, finalPrice, input.reason || null), `discount:${txId}`);
  }
  if (!input.credit) {
    // bank alert: what this service added to the barber's balance
    const m = await db().from('wallet_adjustments').select('amount,balance_after').eq('transaction_id', txId).eq('type', 'commission').limit(1);
    const row = m.data?.[0] as { amount: number; balance_after: number } | undefined;
    if (row && Number(row.amount) > 0) await notify({ barberId: t.barber_id }, messages.bankIn(Number(row.amount), Number(row.balance_after), pd.description || '—'), `bank-in:${txId}`);
  }
  await notifyQueueProgress(t.barber_id);
  return { txId, price: finalPrice };
}
