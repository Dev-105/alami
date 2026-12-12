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
import type { QueueTicket, StoreProduct } from '@/lib/types';
import { gamesFor, playGame } from '@/lib/server/games';
import { applyCoins, serviceCoins } from '@/lib/server/loyalty';
import { redemptionCode } from '@/lib/server/redemptions';
import { after } from 'next/server';
import { sweep } from '@/lib/server/autoflow';
import { getFeatures } from '@/lib/server/features';
import { complaintOpensAt, ticketView } from '@/lib/server/ticketView';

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
  after(() => sweep());
  return ok(await ticketView(ticket));
});

/** Client actions on their ticket: leave queue (سحب النوبة) or switch barber. */
export const POST = handler(async (req: Request, ctx: { params: Promise<{ code: string }> }) => {
  const { code } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const ticket = await findTicket(code);

  // ---- games / feedback / points store (work outside the waiting states too)
  if ((body.action === 'play' || body.action === 'redeem') && !(await getFeatures()).points) throw new HttpError(403, 'POINTS_OFF');
  if (body.action === 'play') return ok(await playGame(ticket, str(body.gameId, 64), { answers: body.answers, pick: body.pick }));

  if (body.action === 'complaint') {
    // a complaint about the barber: from 10 minutes before the turn, during and after it
    const opens = complaintOpensAt(ticket);
    if (!['waiting', 'called', 'in_service', 'done'].includes(ticket.status) || (opens != null && Date.now() < opens)) throw new HttpError(400, 'COMPLAINT_NOT_YET');
    const rating = Math.min(5, Math.max(1, Math.round(Number(body.rating)) || 1));
    const description = str(body.description, 500).trim();
    if (description.length < 3) throw new HttpError(400, 'BAD_REQUEST');
    const ins = await db()
      .from('complaints')
      .insert({ ticket_id: ticket.id, barber_id: ticket.barber_id, branch_id: ticket.branch_id, client_name: ticket.client_name, rating, description })
      .select('id');
    if (ins.error && /complaints_ticket_uidx|duplicate/.test(ins.error.message)) throw new HttpError(409, 'COMPLAINT_ALREADY_SENT');
    if (ins.error) throw new HttpError(503, 'MIGRATION_015_REQUIRED');
    const barber = await getBarber(ticket.barber_id);
    await notify({ owner: true }, messages.complaint(barber.display_name, ticket.client_name, rating), `complaint:${ticket.id}`).catch(() => null);
    return ok({ ok: true });
  }

  if (body.action === 'feedback') {
    // after the cut: rating + "how much did you pay?" → coins only when the amount matches
    if (ticket.status !== 'done') throw new HttpError(400, 'TICKET_NOT_ACTIVE');
    if (ticket.rating != null || ticket.coins_awarded != null || ticket.paid_mismatch) throw new HttpError(409, 'ALREADY_SENT');
    const tx = must(await db().from('transactions').select('final_price,barber_id').eq('ticket_id', ticket.id).maybeSingle()) as {
      final_price: number;
      barber_id: string;
    } | null;
    if (!tx) throw new HttpError(400, 'TICKET_NOT_ACTIVE');
    const rating = Math.min(5, Math.max(1, Math.round(Number(body.rating)) || 5));
    const paid = Number(body.paid);
    const recorded = Number(tx.final_price);
    const match = Number.isFinite(paid) && Math.abs(paid - recorded) <= alamiConfig.loyalty.paidToleranceDh;
    let coins = 0;
    if (match && ticket.customer_id && (await getFeatures()).points) {
      coins = serviceCoins(recorded);
      await applyCoins(ticket.customer_id, coins, 'service', ticket.id, null);
    }
    must(
      await db()
        .from('queue_tickets')
        .update({ rating, feedback: str(body.feedback, 500) || null, paid_claim: Number.isFinite(paid) ? paid : null, paid_mismatch: !match, coins_awarded: match ? coins : null })
        .eq('id', ticket.id)
        .select('id'),
    );
    if (!match) await notify({ owner: true }, messages.paidMismatch(ticket.client_name, recorded, Number.isFinite(paid) ? paid : 0), `mismatch:${ticket.id}`);
    return ok({ ok: true, coins, match });
  }

  if (body.action === 'redeem') {
    // spend coins on a store product: full price → free, fewer coins → proportional discount
    if (!ticket.customer_id) throw new HttpError(400, 'PHONE_REQUIRED');
    const p = must(await db().from('store_products').select('*').eq('id', str(body.productId, 64)).eq('is_active', true).maybeSingle()) as StoreProduct | null;
    if (!p) throw new HttpError(404, 'NOT_FOUND');
    const c = must(await db().from('customers').select('coins').eq('id', ticket.customer_id).maybeSingle()) as { coins: number } | null;
    const want = Math.round(Number(body.points) || p.points_price);
    const points = Math.min(p.points_price, want, c?.coins ?? 0);
    if (points <= 0) throw new HttpError(400, 'NOT_ENOUGH_COINS');
    const free = points >= p.points_price;
    const discount = free ? Number(p.price_dh) : Math.round((Number(p.price_dh) * points) / p.points_price * 100) / 100;
    const base = { product_id: p.id, customer_id: ticket.customer_id, points_used: points, discount_dh: discount, free };
    // a QR code the customer saves and shows; staff scan it to confirm the hand-over (migration 011)
    let ins = await db().from('store_redemptions').insert({ ...base, code: redemptionCode() }).select('id,code').single();
    if (ins.error && /code/.test(ins.error.message)) ins = await db().from('store_redemptions').insert(base).select('id').single();
    const red = must(ins) as { id: string; code?: string | null };
    try {
      const balance = await applyCoins(ticket.customer_id, -points, 'redeem', ticket.id, red.id);
      return ok({ ok: true, free, discount, balance, code: red.code ?? null, product: p.name });
    } catch (e) {
      await db().from('store_redemptions').delete().eq('id', red.id);
      throw e;
    }
  }

  if (body.action === 'cancel' && ticket.status === 'requested') {
    await db().from('queue_tickets').update({ status: 'cancelled', cancelled_at: new Date().toISOString() }).eq('id', ticket.id);
    return ok({ ok: true });
  }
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
