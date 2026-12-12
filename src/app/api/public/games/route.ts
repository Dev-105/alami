import { handler, HttpError, ok, str } from '@/lib/server/http';
import { db } from '@/lib/server/supabase';
import { getBranchBySlug } from '@/lib/server/data';
import { getFeatures } from '@/lib/server/features';
import { gamesFor, playGame } from '@/lib/server/games';
import { ensureCustomer, findCustomer, normPhone } from '@/lib/server/loyalty';
import { assertNotBlocked, clientNet } from '@/lib/server/abuse';

export const dynamic = 'force-dynamic';

/**
 * Games without a turn (from the salon page). The customer is identified by phone
 * (sent in the body, never in the URL) + device:
 *  - { action: 'state', slug, phone?, deviceId? } → games with this customer's state + saved prizes
 *  - { action: 'play',  slug, phone, name?, deviceId?, gameId, answers?, pick? } → play; a prize won
 *    without a turn is saved on the customer and comes with their next ticket.
 */
export const POST = handler(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  if (!(await getFeatures()).points) {
    if (body.action === 'play') throw new HttpError(403, 'POINTS_OFF');
    return ok({ games: [], saved: [], known: false, coins: null });
  }
  const branch = await getBranchBySlug(str(body.slug, 40));
  const deviceId = /^[a-zA-Z0-9-]{8,64}$/.test(str(body.deviceId, 64)) ? str(body.deviceId, 64) : null;
  const phone = str(body.phone, 20);

  if (body.action === 'play') {
    if (phone && !normPhone(phone)) throw new HttpError(400, 'BAD_PHONE');
    await assertNotBlocked(deviceId, clientNet(req));
    const customer = phone ? await ensureCustomer(phone, str(body.name, 60) || undefined) : null;
    const r = await playGame({ branchId: branch.id, customer, deviceId }, str(body.gameId, 64), { answers: body.answers, pick: body.pick });
    return ok(r);
  }

  // booking form: the prizes saved on this phone (to apply one with the new ticket)
  if (body.action === 'saved') {
    const customer = phone ? await findCustomer(phone) : null;
    return ok({ saved: customer ? await savedPrizes(customer.id) : [] });
  }

  // state
  const customer = phone ? await findCustomer(phone) : null;
  // a valid phone that never booked can still play (the customer is created on the first play)
  const player = customer ?? (normPhone(phone) ? { id: '', phone: normPhone(phone)! } : null);
  const games = await gamesFor(branch.id, undefined, { customer: player, deviceId });
  const saved = customer ? await savedPrizes(customer.id) : [];
  return ok({ games, saved, known: !!customer, coins: customer?.coins ?? null });
});

async function savedPrizes(customerId: string) {
  const r = await db().from('customer_rewards').select('id,reward,created_at').eq('customer_id', customerId).eq('status', 'saved').order('created_at');
  if (r.error) return [];
  return (r.data as { id: string; reward: { label?: string; game?: string }; created_at: string }[]).map((x) => ({
    id: x.id,
    label: x.reward?.label ?? '',
    game: x.reward?.game ?? '',
    created_at: x.created_at,
  }));
}
