import { NextResponse } from 'next/server';
import { db, SetupError } from './supabase';
import { getBankSession, getSession } from './session';

export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message || code);
  }
}

const KNOWN_DB_CODES = [
  'REASON_REQUIRED',
  'TICKET_NOT_ACTIVE',
  'TICKET_NOT_FOUND',
  'INVALID_AMOUNT',
  'NOTHING_TO_PAY',
  'AMOUNT_EXCEEDS_BALANCE',
  'AMOUNT_EXCEEDS_SAVINGS',
  'PIN_TOO_SHORT',
  'INVALID_TYPE',
  'NOT_ENOUGH_COINS',
  'ALREADY_PLAYED',
  'GAME_CLOSED',
  'GAME_NOT_STARTED',
  'BARBER_NOT_FOUND',
];

export function ok(data: unknown, init?: number) {
  return NextResponse.json(data, { status: init ?? 200, headers: { 'Cache-Control': 'no-store' } });
}

/** Wrap a route handler: maps errors to JSON { error }. */
export function handler<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.code, message: e.message }, { status: e.status });
      if (e instanceof SetupError) {
        console.error('[alami] setup:', e.code, e.message);
        return NextResponse.json({ error: e.code, message: e.message }, { status: 503 });
      }
      const msg = e instanceof Error ? e.message : String(e);
      const code = KNOWN_DB_CODES.find((c) => msg.includes(c));
      if (code) return NextResponse.json({ error: code }, { status: 400 });
      console.error('[alami]', e);
      return NextResponse.json({ error: 'SERVER_ERROR', message: msg }, { status: 500 });
    }
  };
}

export async function requireAdmin() {
  const s = await getSession();
  if (!s || s.role !== 'admin') throw new HttpError(401, 'UNAUTHORIZED');
  return s;
}

/**
 * Barber screen access. A barber session must match the barber's current session_version
 * (revoked by PIN / QR change). The owner in work mode (admin session with `actAs`) works
 * as the chosen barber without a PIN – `byOwner` tells the routes who is really acting.
 */
export async function requireBarberCtx(): Promise<{ id: string; byOwner: boolean }> {
  const s = await getSession();
  if (s?.role === 'admin' && s.actAs) {
    const { data } = await db().from('barbers').select('id,is_active').eq('id', s.actAs).maybeSingle();
    if (!data || !(data as { is_active: boolean }).is_active) throw new HttpError(401, 'UNAUTHORIZED');
    return { id: s.actAs, byOwner: true };
  }
  return { id: await requireBarber(), byOwner: false };
}

/** Barber session must match the barber's current session_version (revoked by PIN / QR change). */
export async function requireBarber() {
  const s = await getSession();
  if (s?.role === 'admin' && s.actAs) return (await requireBarberCtx()).id;
  if (!s || s.role !== 'barber') throw new HttpError(401, 'UNAUTHORIZED');
  const { data } = await db().from('barbers').select('session_version,is_active,is_frozen').eq('id', s.id).maybeSingle();
  const b = data as { session_version: number; is_active: boolean; is_frozen: boolean } | null;
  if (!b || !b.is_active || b.is_frozen || (b.session_version ?? 1) !== (s.v ?? 1)) throw new HttpError(401, 'UNAUTHORIZED');
  return s.id;
}

/**
 * Bank access: the bank's own sign-in (a salon session is not enough). Revoked by a new bank
 * password or by the barber's PIN / QR change. The owner in work mode may look, never transfer.
 */
export async function requireBankCtx(): Promise<{ id: string; byOwner: boolean }> {
  const s = await getBankSession();
  if (s) {
    const { data } = await db().from('barbers').select('*').eq('id', s.id).maybeSingle();
    const b = data as { session_version: number; bank_version?: number; is_active: boolean; is_frozen: boolean } | null;
    if (b && b.is_active && !b.is_frozen && (b.session_version ?? 1) === s.v && (b.bank_version ?? 1) === s.bv) return { id: s.id, byOwner: false };
  }
  const owner = await getSession();
  if (owner?.role === 'admin' && owner.actAs) return requireBarberCtx();
  throw new HttpError(401, 'UNAUTHORIZED');
}

export function str(v: unknown, max = 200): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

export function numv(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}
