import { HttpError } from './http';
import { db, must } from './supabase';

/**
 * Credit ("نوار") paid: mark it settled and add the barber's held share to his wallet
 * (SQL credit_settle, migration 015). Returns the amount added to the barber.
 * Without migration 015 it only marks the credit as paid (old behaviour).
 */
export async function settleCredit(txId: string, by: string): Promise<number> {
  const r = await db().rpc('credit_settle', { p_tx: txId, p_by: by });
  if (!r.error) return Number(r.data ?? 0);
  if (/NOT_FOUND/.test(r.error.message)) throw new HttpError(404, 'NOT_FOUND');
  if (!/credit_settle|function/.test(r.error.message)) must(r);
  const rows = must(
    await db()
      .from('transactions')
      .update({ credit_settled_at: new Date().toISOString(), credit_settled_by: by })
      .eq('id', txId)
      .eq('is_credit', true)
      .is('credit_settled_at', null)
      .select('id'),
  ) as { id: string }[];
  if (!rows.length) throw new HttpError(404, 'NOT_FOUND');
  return 0;
}
