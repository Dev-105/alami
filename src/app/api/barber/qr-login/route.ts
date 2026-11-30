import { handler, HttpError, ok, str } from '@/lib/server/http';
import { db, must } from '@/lib/server/supabase';
import { setSession } from '@/lib/server/session';

export const dynamic = 'force-dynamic';

/**
 * Barber quick-login: the personal login QR (/b/<token>) posts its token here.
 * The token is kept on the device so an installed PWA (separate cookie jar on iOS)
 * or an expired cookie can silently log in again. Owner can revoke by regenerating.
 */
export const POST = handler(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  const token = str(body.token, 80);
  if (!/^[a-f0-9]{16,64}$/.test(token)) throw new HttpError(401, 'BAD_LOGIN');
  const b = must(
    await db().from('barbers').select('id,session_version,is_active,is_frozen').eq('login_token', token).maybeSingle(),
  ) as { id: string; session_version: number; is_active: boolean; is_frozen: boolean } | null;
  if (!b || !b.is_active || b.is_frozen) {
    await new Promise((r) => setTimeout(r, 500));
    throw new HttpError(401, 'BAD_LOGIN');
  }
  await setSession({ role: 'barber', id: b.id, v: b.session_version ?? 1 });
  return ok({ ok: true });
});
