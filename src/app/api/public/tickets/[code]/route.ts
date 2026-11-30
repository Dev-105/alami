import { handler, HttpError, ok, str } from '@/lib/server/http';
import { db, must } from '@/lib/server/supabase';
import {
  createTicket,
  expireGrace,
  getBarber,
  getBranch,
  getBranchBarbers,
  getBranchCatalog,
  loadBarberDay,
  loadBarberDays,
  recalcBarber,
  today,
  toPublicDay,
} from '@/lib/server/data';
import { alamiConfig } from '@/config/alami.config';
import { messages, notify } from '@/lib/server/push';
import { notifyQueueProgress } from '@/lib/server/pushEvents';
import { assertNotBlocked, clientNet, recordAction } from '@/lib/server/abuse';
import type { QueueTicket } from '@/lib/types';

export const dynamic = 'force-dynamic';

async function findTicket(code: string): Promise<QueueTicket> {
  const t = must(await db().from('queue_tickets').select('*').eq('ticket_code', code.toUpperCase()).maybeSingle());
  if (!t) throw new HttpError(404, 'NOT_FOUND');
  return t as QueueTicket;
}

export const GET = handler(async (_req: Request, ctx: { params: Promise<{ code: string }> }) => {
  const { code } = await ctx.params;
  await expireGrace(true); // an expired call shows as such right away (and unlocks the client)
  const ticket = await findTicket(code);
  const barber = await getBarber(ticket.barber_id);
  const branch = await getBranch(barber.branch_id);
  const { services, offers } = await getBranchCatalog(branch.id);
  const day = await loadBarberDay(barber, branch, ticket.service_date);
  const est = day.est.estimates[ticket.id] ?? null;
  const pub = toPublicDay(day);

  let others: { id: string; display_name: string; waitingCount: number; nextFreeAt: number }[] = [];
  if (['waiting', 'called'].includes(ticket.status) && ticket.service_date === today() && !ticket.is_booking) {
    const all = (await getBranchBarbers(branch.id)).filter((b) => b.id !== barber.id);
    const days = await loadBarberDays(branch, all, today());
    others = days
      .map(toPublicDay)
      .filter((d) => d.acceptingToday)
      .map((d) => ({ id: d.id, display_name: d.display_name, waitingCount: d.waitingCount, nextFreeAt: d.nextFreeAt }));
  }

  const offer = ticket.offer_id ? offers.find((o) => o.id === ticket.offer_id) : null;
  return ok({
    serverNow: Date.now(),
    graceMinutes: ticket.grace_minutes ?? alamiConfig.timing.graceMinutes,
    ticket: {
      id: ticket.id,
      code: ticket.ticket_code,
      number: ticket.queue_number,
      name: ticket.client_name,
      status: ticket.status,
      service_date: ticket.service_date,
      is_booking: ticket.is_booking,
      is_walk_in: ticket.is_walk_in,
      requested_slot_at: ticket.requested_slot_at,
      base_estimated_at: ticket.base_estimated_at,
      called_at: ticket.called_at,
      duration_minutes: ticket.duration_minutes,
      expected_price: ticket.expected_price,
      services: services.filter((s) => ticket.service_ids.includes(s.id)),
      offer: offer ? { title_darja: offer.title_darja, title_ar: offer.title_ar, price: offer.price } : null,
    },
    est,
    peopleAhead:
      !est || est.position === 0
        ? 0
        : est.position - 1 + (day.tickets.some((x) => x.status === 'in_service') ? 1 : 0),
    barber: { id: barber.id, display_name: barber.display_name, chair_number: barber.chair_number, chair_status: barber.chair_status },
    branch: { name: branch.name, slug: branch.slug, address: branch.address, location_url: branch.location_url },
    day: pub,
    others,
  });
});

/** Client actions on their ticket: leave queue (سحب النوبة) or switch barber. */
export const POST = handler(async (req: Request, ctx: { params: Promise<{ code: string }> }) => {
  const { code } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const ticket = await findTicket(code);
  if (!['waiting', 'called'].includes(ticket.status)) throw new HttpError(400, 'TICKET_NOT_ACTIVE');

  const devId = (ticket as QueueTicket & { device_id?: string | null }).device_id ?? null;
  const net = clientNet(req);

  if (body.action === 'cancel') {
    await db().from('queue_tickets').update({ status: 'cancelled', cancelled_at: new Date().toISOString() }).eq('id', ticket.id);
    await recalcBarber(ticket.barber_id, ticket.service_date);
    await notify({ barberId: ticket.barber_id }, messages.clientLeft(ticket.client_name, ticket.queue_number), `left:${ticket.id}`);
    await notifyQueueProgress(ticket.barber_id); // the one behind may now be next
    // leaving is always allowed (it frees the chair), but it counts toward the daily limit
    await recordAction('cancel', devId, net, ticket.id);
    return ok({ ok: true });
  }

  if (body.action === 'switch') {
    const barberId = str(body.barberId, 64);
    if (!barberId || barberId === ticket.barber_id) throw new HttpError(400, 'BAD_REQUEST');
    await assertNotBlocked(devId, net); // switching loops are blocked once over the daily limit
    const target = await getBarber(barberId);
    if (target.branch_id !== ticket.branch_id) throw new HttpError(400, 'BAD_REQUEST');
    // Create the new ticket first – if the new barber is full, the old ticket stays.
    const { ticket: nt } = await createTicket({
      barberId,
      name: ticket.client_name,
      phone: ticket.client_phone || undefined,
      serviceIds: ticket.service_ids,
      offerId: ticket.offer_id,
      isWalkIn: ticket.is_walk_in,
      deviceId: (ticket as QueueTicket & { device_id?: string | null }).device_id ?? null,
      replacingTicketId: ticket.id,
    });
    await db().from('queue_tickets').update({ status: 'cancelled', cancelled_at: new Date().toISOString() }).eq('id', ticket.id);
    await recalcBarber(ticket.barber_id, ticket.service_date);
    await notify({ barberId: ticket.barber_id }, messages.clientLeft(ticket.client_name, ticket.queue_number), `left:${ticket.id}`);
    await notify({ barberId: nt.barber_id }, messages.newClient(nt.client_name, nt.queue_number, false), `new:${nt.id}`);
    // the device's push subscription follows the client to the new ticket
    await db().from('push_subscriptions').update({ ticket_id: nt.id }).eq('ticket_id', ticket.id);
    await recordAction('switch', devId, net, nt.id);
    await notifyQueueProgress(ticket.barber_id);
    return ok({ code: nt.ticket_code });
  }

  throw new HttpError(400, 'BAD_REQUEST');
});
