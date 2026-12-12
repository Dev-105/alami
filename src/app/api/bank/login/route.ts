import { handler, HttpError, ok, str } from '@/lib/server/http';
import { db, must } from '@/lib/server/supabase';
import { clearBankSession, setBankSession } from '@/lib/server/session';

export const dynamic = 'force-dynamic';

/** Bank sign-in: the ID (or name) + password given by the owner. Separate from the salon session. */
export const POST = handler(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  if (body.logout) {
    await clearBankSession();
    return ok({ ok: true });
  }
  const login = str(body.login, 60);
  const password = str(body.password, 40);
  if (!login || !password) throw new HttpError(400, 'BAD_LOGIN');
  const r = await db().rpc('bank_login_verify', { p_login: login, p_pass: password });
  if (r.error && /bank_login_verify/.test(r.error.message)) throw new HttpError(503, 'MIGRATION_018_REQUIRED');
  const b = must(r) as { locked?: boolean; id: string; name: string; v: number; bv: number } | null;
  if (b?.locked) throw new HttpError(429, 'BANK_LOCKED');
  if (!b) throw new HttpError(401, 'BAD_LOGIN');
  await setBankSession({ id: b.id, v: b.v, bv: b.bv });
  return ok({ ok: true, name: b.name });
});
