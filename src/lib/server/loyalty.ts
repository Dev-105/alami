import { randomInt } from 'crypto';
import { alamiConfig } from '@/config/alami.config';
import { db, must } from './supabase';

/**
 * Customer coins (النقاط) – customers are identified by phone number only (no account).
 * Every change goes through the SQL function coins_apply (row lock, never negative).
 */

/** Moroccan-friendly normalisation: 06 12 34 56 78 → 212612345678. null when unusable. */
export function normPhone(raw: string | null | undefined): string | null {
  let d = String(raw ?? '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 10 && d.startsWith('0')) d = '212' + d.slice(1);
  if (d.length === 9 && /^[5-7]/.test(d)) d = '212' + d;
  return d.length >= 9 && d.length <= 15 ? d : null;
}

export interface CustomerRow {
  id: string;
  phone: string;
  name: string | null;
  coins: number;
}

/** Tables from migration 009 present? (the app keeps working without them) */
export function loyaltyMissing(e: { message?: string; code?: string } | null | undefined) {
  return !!e && (e.code === '42P01' || e.code === 'PGRST205' || /customers|coin_ledger|does not exist|schema cache/i.test(e.message ?? ''));
}

export async function findCustomer(phone: string): Promise<CustomerRow | null> {
  const p = normPhone(phone);
  if (!p) return null;
  const r = await db().from('customers').select('id,phone,name,coins').eq('phone', p).maybeSingle();
  if (r.error) return null;
  return r.data as CustomerRow | null;
}

/** Get or create the customer; first time → welcome coins. Never throws (loyalty is optional). */
export async function ensureCustomer(phone: string | null | undefined, name?: string): Promise<(CustomerRow & { isNew: boolean }) | null> {
  const p = normPhone(phone);
  if (!p) return null;
  try {
    const found = await db().from('customers').select('id,phone,name,coins').eq('phone', p).maybeSingle();
    if (found.error) return null;
    if (found.data) {
      await db().from('customers').update({ last_seen_at: new Date().toISOString(), ...(name ? { name } : {}) }).eq('id', found.data.id);
      return { ...(found.data as CustomerRow), isNew: false };
    }
    const ins = await db().from('customers').insert({ phone: p, name: name || null }).select('id,phone,name,coins').single();
    if (ins.error) {
      // created at the same moment by another request
      const again = await db().from('customers').select('id,phone,name,coins').eq('phone', p).maybeSingle();
      return again.data ? { ...(again.data as CustomerRow), isNew: false } : null;
    }
    const c = ins.data as CustomerRow;
    const welcome = alamiConfig.loyalty.welcomeCoins;
    const bal = welcome > 0 ? await applyCoins(c.id, welcome, 'welcome', null, null) : 0;
    return { ...c, coins: bal, isNew: true };
  } catch {
    return null;
  }
}

export async function applyCoins(customerId: string, delta: number, reason: string, ticketId: string | null, refId: string | null): Promise<number> {
  return Number(
    must(await db().rpc('coins_apply', { p_customer: customerId, p_delta: Math.round(delta), p_reason: reason, p_ticket: ticketId, p_ref: refId })),
  );
}

/** Semi-random service coins: a base on the amount paid + a small random bonus. */
export function serviceCoins(paid: number): number {
  const { coinsPerDh, randomBonusMax, minServiceCoins } = alamiConfig.loyalty;
  return Math.max(minServiceCoins, Math.round(paid * coinsPerDh)) + randomInt(randomBonusMax + 1);
}
