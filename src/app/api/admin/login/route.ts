import { handler, HttpError, ok, str } from '@/lib/server/http';
import { clearSession, getSession, safeEqual, setSession } from '@/lib/server/session';

export const dynamic = 'force-dynamic';

export const GET = handler(async () => {
  const s = await getSession();
  return ok({ admin: s?.role === 'admin' });
});

export const POST = handler(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  if (body.logout) {
    await clearSession();
    return ok({ ok: true });
  }
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) throw new HttpError(503, 'SETUP_MISSING');
  const password = str(body.password, 200);
  if (!password || !safeEqual(password, expected)) {
    await new Promise((r) => setTimeout(r, 600)); // slow down guessing
    throw new HttpError(401, 'BAD_LOGIN');
  }
  await setSession({ role: 'admin' });
  return ok({ ok: true });
});
