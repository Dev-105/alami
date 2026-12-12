import { handler, HttpError, ok, requireBankCtx, str } from '@/lib/server/http';
import { db, must } from '@/lib/server/supabase';
import { getSession } from '@/lib/server/session';
import { pushConfigured } from '@/lib/server/push';

export const dynamic = 'force-dynamic';

/** Is push available on this server (VAPID keys set)? */
export const GET = handler(async () => ok({ enabled: pushConfigured(), publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null }));

/**
 * Save / update this device's push subscription.
 * Role is decided by the server: barber/owner from the session cookie, customer from a ticket code.
 * Upsert by endpoint → re-subscribing never creates duplicates.
 */
export const POST = handler(async (req: Request) => {
  if (!pushConfigured()) throw new HttpError(503, 'PUSH_DISABLED');
  const body = await req.json().catch(() => ({}));
  const sub = body.subscription as { endpoint?: string; keys?: { p256dh?: string; auth?: string } } | undefined;
  const endpoint = str(sub?.endpoint, 1000);
  const p256dh = str(sub?.keys?.p256dh, 200);
  const auth = str(sub?.keys?.auth, 100);
  if (!/^https:\/\//.test(endpoint) || !p256dh || !auth) throw new HttpError(400, 'BAD_REQUEST');

  const wanted = str(body.role, 20);
  const lang = body.lang === 'ar' ? 'ar' : 'darja';
  const deviceId = str(body.deviceId, 64) || null;
  const session = await getSession();
  let row: Record<string, unknown>;

  if (wanted === 'barber') {
    // from the salon app, or from the bank (its own sign-in)
    const bank = session?.role === 'barber' ? null : await requireBankCtx();
    if (bank?.byOwner) throw new HttpError(401, 'UNAUTHORIZED');
    row = { role: 'barber', barber_id: session?.role === 'barber' ? session.id : bank!.id, ticket_id: null };
  } else if (wanted === 'owner') {
    if (session?.role !== 'admin') throw new HttpError(401, 'UNAUTHORIZED');
    row = { role: 'owner', barber_id: null, ticket_id: null };
  } else {
    const code = str(body.ticketCode, 20).toUpperCase();
    const t = must(await db().from('queue_tickets').select('id').eq('ticket_code', code).maybeSingle()) as { id: string } | null;
    if (!t) throw new HttpError(404, 'NOT_FOUND');
    row = { role: 'customer', barber_id: null, ticket_id: t.id };
  }

  // One browser = one endpoint, but it may act as customer, barber and owner in different tabs:
  // keep one row per (endpoint, role) so roles never overwrite each other.
  const values = { endpoint, p256dh, auth, lang, device_id: deviceId, failed_count: 0, updated_at: new Date().toISOString(), ...row };
  const res = await db().from('push_subscriptions').upsert(values, { onConflict: 'endpoint,role' }).select('id');
  if (res.error) must(await db().from('push_subscriptions').upsert(values, { onConflict: 'endpoint' }).select('id')); // before migration 005
  return ok({ ok: true });
});

/** Remove this device's subscriptions (user turned notifications off on this browser). */
export const DELETE = handler(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  const endpoint = str(body.endpoint, 1000);
  if (endpoint) await db().from('push_subscriptions').delete().eq('endpoint', endpoint);
  return ok({ ok: true });
});
