import { handler, HttpError, numv, ok, str } from '@/lib/server/http';
import { createTicket, getBarber, today } from '@/lib/server/data';
import { messages, notify } from '@/lib/server/push';
import { assertNotBlocked, clientNet, recordAction } from '@/lib/server/abuse';
import { ticketView } from '@/lib/server/ticketView';

export const dynamic = 'force-dynamic';

/** Client takes a queue number (شد النوبة) or books tomorrow. */
export const POST = handler(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  const name = str(body.name, 60);
  const barberId = str(body.barberId, 64);
  if (!name || !barberId) throw new HttpError(400, 'BAD_REQUEST');
  const slotAt = body.slotAt ? numv(body.slotAt) : null;
  const devId = /^[a-zA-Z0-9-]{8,64}$/.test(str(body.deviceId, 64)) ? str(body.deviceId, 64) : null;
  const net = clientNet(req);
  await assertNotBlocked(devId, net); // abuse lock: device or same Wi-Fi blocked today
  const { ticket } = await createTicket({
    barberId,
    name,
    phone: str(body.phone, 20) || undefined,
    serviceIds: Array.isArray(body.serviceIds) ? body.serviceIds.map((x: unknown) => str(x, 64)).filter(Boolean) : [],
    offerId: str(body.offerId, 64) || null,
    slotAt: slotAt && Number.isFinite(slotAt) ? slotAt : null,
    deviceId: devId,
    request: false, // customer requests were removed: the barber adds customers himself
    requestNote: str(body.note, 200) || undefined,
    rewardId: /^[0-9a-f-]{36}$/i.test(str(body.rewardId, 40)) ? str(body.rewardId, 40) : undefined,
  });
  await recordAction('take', devId, net, ticket.id);
  if (ticket.status === 'requested') {
    const forTomorrow = ticket.service_date > today();
    const barber = await getBarber(ticket.barber_id);
    await notify({ barberId: ticket.barber_id }, messages.newRequest(ticket.client_name, barber.display_name, forTomorrow), `req:${ticket.id}`);
    await notify({ owner: true }, { ...messages.newRequest(ticket.client_name, barber.display_name, forTomorrow), url: '/admin#overview' }, `req-owner:${ticket.id}`);
  } else {
    await notify({ barberId: ticket.barber_id }, messages.newClient(ticket.client_name, ticket.queue_number, ticket.is_booking), `new:${ticket.id}`);
  }
  // the ticket screen's full data comes with the answer → it opens instantly, no second request
  const view = await ticketView(ticket).catch(() => null);
  return ok({ code: ticket.ticket_code, requested: ticket.status === 'requested', view }, 201);
});
