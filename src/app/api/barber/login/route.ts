import { handler, HttpError, ok, str } from '@/lib/server/http';
import { db, must } from '@/lib/server/supabase';
import { clearSession, setSession } from '@/lib/server/session';

export const dynamic = 'force-dynamic';

/** List of barbers to pick from on the login screen. */
export const GET = handler(async () => {
  const rows = must(
    await db()
      .from('barbers')
      .select('id,display_name,chair_number,branch:branches(name)')
      .eq('is_active', true)
      .eq('is_frozen', false)
      .order('display_name'),
  );
  return ok({ barbers: rows });
});

export const POST = handler(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  if (body.logout) {
    await clearSession();
    return ok({ ok: true });
  }
  const barberId = str(body.barberId, 64);
  const pin = str(body.pin, 20);
  if (!barberId || !pin) throw new HttpError(400, 'BAD_LOGIN');
  const valid = must(await db().rpc('verify_barber_pin', { p_barber_id: barberId, p_pin: pin }));
  if (!valid) throw new HttpError(401, 'BAD_LOGIN');
  const row = must(await db().from('barbers').select('session_version').eq('id', barberId).single()) as { session_version: number };
  await setSession({ role: 'barber', id: barberId, v: row.session_version ?? 1 });
  return ok({ ok: true });
});
