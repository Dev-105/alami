import { handler, HttpError, ok, requireAdmin, str } from '@/lib/server/http';
import { db } from '@/lib/server/supabase';
import { setSession } from '@/lib/server/session';

export const dynamic = 'force-dynamic';

/**
 * Owner work mode: the owner (admin session) also works on a chair.
 * POST { barberId } → the same owner session now opens /barber as that barber (no PIN, no
 * second login); POST { barberId: null } → back to the plain owner session.
 * The owner keeps full owner access the whole time.
 */
export const GET = handler(async () => {
  const s = await requireAdmin();
  return ok({ actAs: s.actAs ?? null });
});

export const POST = handler(async (req: Request) => {
  await requireAdmin();
  const body = await req.json().catch(() => ({}));
  const barberId = str(body.barberId, 64);
  if (!barberId) {
    await setSession({ role: 'admin' });
    return ok({ actAs: null });
  }
  const { data } = await db().from('barbers').select('id,is_active').eq('id', barberId).maybeSingle();
  if (!data || !(data as { is_active: boolean }).is_active) throw new HttpError(404, 'NOT_FOUND');
  await setSession({ role: 'admin', actAs: barberId });
  return ok({ actAs: barberId });
});
