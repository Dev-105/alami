import { handler, HttpError, numv, ok, str } from '@/lib/server/http';
import { createTicket } from '@/lib/server/data';
import { messages, notify } from '@/lib/server/push';
import { assertNotBlocked, clientNet, recordAction } from '@/lib/server/abuse';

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
  });
  await recordAction('take', devId, net, ticket.id);
  await notify({ barberId: ticket.barber_id }, messages.newClient(ticket.client_name, ticket.queue_number, ticket.is_booking), `new:${ticket.id}`);
  return ok({ code: ticket.ticket_code }, 201);
});
