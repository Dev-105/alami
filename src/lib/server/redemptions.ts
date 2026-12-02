import { randomInt } from 'crypto';
import { db, must } from './supabase';
import { HttpError } from './http';
import { getBarber, today } from './data';

/**
 * Points-store redemptions (متجر النقاط). The customer gets a QR (code) to show; staff
 * scan it and confirm the hand-over. Confirming books the gift / discount as a shop
 * expense (category 'loyalty', paid by the owner = "مول الشي") in the salon where it was
 * handed over, so the cost is never untracked.
 */

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function redemptionCode(): string {
  let s = '';
  for (let i = 0; i < 10; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

export interface RedemptionView {
  id: string;
  code: string | null;
  status: 'pending' | 'done' | 'cancelled';
  points_used: number;
  discount_dh: number;
  free: boolean;
  created_at: string;
  done_at: string | null;
  confirmed_by: string | null;
  product: { name: string; price_dh: number; points_price: number; branch_id: string | null } | null;
  customer: { phone: string; name: string | null } | null;
}

const SELECT = '*, product:store_products(name,price_dh,points_price,branch_id), customer:customers(phone,name)';

export async function findRedemption(by: { code?: string; id?: string }): Promise<RedemptionView | null> {
  let q = db().from('store_redemptions').select(SELECT);
  if (by.code) q = q.eq('code', by.code.toUpperCase());
  else if (by.id) q = q.eq('id', by.id);
  else return null;
  const r = await q.maybeSingle();
  if (r.error) return null;
  return r.data as RedemptionView | null;
}

/** Phone shown to staff without the middle digits. */
export const maskPhone = (p?: string | null) => (p ? `${p.slice(0, 4)}•••${p.slice(-3)}` : '');

export type Confirmer = { kind: 'barber'; id: string; byOwner?: boolean } | { kind: 'owner' };

export async function confirmRedemption(by: { code?: string; id?: string }, who: Confirmer, branchId?: string | null) {
  const r = await findRedemption(by);
  if (!r) throw new HttpError(404, 'NOT_FOUND');
  if (r.status !== 'pending') throw new HttpError(409, r.status === 'done' ? 'ALREADY_REDEEMED' : 'REDEMPTION_CANCELLED');

  // where was it handed over: the barber's salon, else the product's salon, else the given / first one
  let branch = branchId || null;
  let label = 'owner';
  if (who.kind === 'barber') {
    const b = await getBarber(who.id);
    branch = b.branch_id;
    label = who.byOwner ? `owner:${b.display_name}` : `barber:${b.display_name}`;
  }
  branch = branch || r.product?.branch_id || null;
  if (!branch) {
    const first = must(await db().from('branches').select('id').eq('is_active', true).order('created_at').limit(1)) as { id: string }[];
    branch = first[0]?.id ?? null;
  }

  // lock the row first (only one confirmation wins)
  const upd = must(
    await db()
      .from('store_redemptions')
      .update({ status: 'done', done_at: new Date().toISOString(), confirmed_by: label, branch_id: branch })
      .eq('id', r.id)
      .eq('status', 'pending')
      .select('id'),
  ) as { id: string }[];
  if (!upd.length) throw new HttpError(409, 'ALREADY_REDEEMED');

  // accounting: the value given away is a shop expense paid by the owner (never untracked)
  let expenseId: string | null = null;
  const amount = Math.round(Number(r.discount_dh) * 100) / 100;
  if (branch && amount > 0) {
    const row = {
      branch_id: branch,
      barber_id: who.kind === 'barber' && !who.byOwner ? who.id : null,
      description: `متجر النقاط: ${r.product?.name ?? '—'}${r.free ? ' (فابور)' : ''} · ${maskPhone(r.customer?.phone)} · ${r.code ?? ''}`.slice(0, 120),
      category: 'loyalty',
      amount,
      paid_by: 'owner',
      expense_date: today(),
    };
    let ins = await db().from('shop_expenses').insert({ ...row, created_by: who.kind === 'barber' && !who.byOwner ? 'barber' : 'owner' }).select('id').single();
    if (ins.error && /created_by/.test(ins.error.message)) ins = await db().from('shop_expenses').insert(row).select('id').single();
    expenseId = (must(ins) as { id: string }).id;
    await db().from('store_redemptions').update({ expense_id: expenseId }).eq('id', r.id);
  }
  return { ...r, status: 'done' as const, expenseId, amount };
}
