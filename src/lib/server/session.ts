import { createHmac, timingSafeEqual } from 'crypto';
import { cookies } from 'next/headers';

const COOKIE = 'alami_session';
const BANK_COOKIE = 'alami_bank';
const BANK_MAX_AGE = 60 * 60 * 24 * 30; // 30 days, then the password again
const MAX_AGE = 60 * 60 * 24 * 14; // 14 days
const BARBER_MAX_AGE = 60 * 60 * 24 * 180; // barbers stay logged in (QR login, installed PWA)

/** admin.actAs = barber id the owner is working as (owner work mode). */
export type Session = { role: 'admin'; actAs?: string; exp: number } | { role: 'barber'; id: string; v?: number; exp: number };
/** The bank has its own sign-in and its own cookie. */
export type BankSession = { role: 'bank'; id: string; v: number; bv: number; exp: number };

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) throw new Error('SESSION_SECRET missing or too short');
  return s;
}

function sign(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('base64url');
}

export function encodeSession(s: Session | BankSession): string {
  const p = Buffer.from(JSON.stringify(s)).toString('base64url');
  return `${p}.${sign(p)}`;
}

export function decodeSession(token: string | undefined): Session | null {
  if (!token) return null;
  const [p, sig] = token.split('.');
  if (!p || !sig) return null;
  const expected = sign(p);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const s = JSON.parse(Buffer.from(p, 'base64url').toString()) as Session;
    if (s.exp < Date.now()) return null;
    return s;
  } catch {
    return null;
  }
}

export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  return decodeSession(jar.get(COOKIE)?.value);
}

export async function setSession(s: { role: 'admin'; actAs?: string } | { role: 'barber'; id: string; v: number }) {
  const jar = await cookies();
  const age = s.role === 'barber' ? BARBER_MAX_AGE : MAX_AGE;
  const full = { ...s, exp: Date.now() + age * 1000 } as Session;
  jar.set(COOKIE, encodeSession(full), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: age,
  });
}

export async function clearSession() {
  const jar = await cookies();
  jar.delete(COOKIE);
}

export async function getBankSession(): Promise<BankSession | null> {
  const jar = await cookies();
  const s = decodeSession(jar.get(BANK_COOKIE)?.value) as BankSession | null;
  return s?.role === 'bank' ? s : null;
}

export async function setBankSession(s: { id: string; v: number; bv: number }) {
  const jar = await cookies();
  jar.set(BANK_COOKIE, encodeSession({ role: 'bank', ...s, exp: Date.now() + BANK_MAX_AGE * 1000 }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: BANK_MAX_AGE,
  });
}

export async function clearBankSession() {
  const jar = await cookies();
  jar.delete(BANK_COOKIE);
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
