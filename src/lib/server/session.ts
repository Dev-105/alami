import { createHmac, timingSafeEqual } from 'crypto';
import { cookies } from 'next/headers';

const COOKIE = 'alami_session';
const MAX_AGE = 60 * 60 * 24 * 14; // 14 days
const BARBER_MAX_AGE = 60 * 60 * 24 * 180; // barbers stay logged in (QR login, installed PWA)

/** admin.actAs = barber id the owner is working as (owner work mode). */
export type Session = { role: 'admin'; actAs?: string; exp: number } | { role: 'barber'; id: string; v?: number; exp: number };

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) throw new Error('SESSION_SECRET missing or too short');
  return s;
}

function sign(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('base64url');
}

export function encodeSession(s: Session): string {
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

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
