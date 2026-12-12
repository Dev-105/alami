import { db } from './supabase';
import { getBarber, getBranch, getBranchBarbers, getBranchCatalog, loadBarberDay, loadBarberDays, today, toPublicDay } from './data';
import { alamiConfig } from '@/config/alami.config';
import { gamesFor } from './games';
import { getFeatures } from './features';
import type { QueueTicket, StoreProduct } from '@/lib/types';

/**
 * Everything the customer's ticket screen shows (number, estimates, timeline, games,
 * coins, store…). Used by GET /api/public/tickets/<code> AND returned together with a new
 * ticket, so the ticket screen opens instantly from it – no second request.
 */
/** Complaints open 10 minutes before the turn (null = already open: in the chair / done). */
export function complaintOpensAt(ticket: QueueTicket): number | null {
  if (!['waiting', 'called'].includes(ticket.status)) return null;
  const at = ticket.current_estimated_at || ticket.base_estimated_at || ticket.requested_slot_at;
  if (!at) return null;
  return new Date(at).getTime() - alamiConfig.timing.complaintOpensBeforeMinutes * 60_000;
}

export async function ticketView(ticket: QueueTicket) {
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

  const { points } = await getFeatures();
  // Coins, games and the points store (migration 009 – all optional)
  const [games, cust, prods, compl, visit] = await Promise.all([
    points ? gamesFor(branch.id, ticket) : Promise.resolve([]),
    ticket.customer_id ? db().from('customers').select('coins').eq('id', ticket.customer_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    db().from('store_products').select('*').eq('is_active', true).or(`branch_id.is.null,branch_id.eq.${branch.id}`).order('sort_order'),
    db().from('complaints').select('id,status').eq('ticket_id', ticket.id).limit(1),
    ticket.status === 'done' ? db().from('coin_ledger').select('delta').eq('ticket_id', ticket.id).eq('reason', 'visit') : Promise.resolve({ data: [], error: null }),
  ]);
  const complaintRow = ((compl.data ?? []) as { id: string; status: string }[])[0];
  const opensAt = est && ['waiting', 'called'].includes(ticket.status) ? est.startAt - alamiConfig.timing.complaintOpensBeforeMinutes * 60_000 : complaintOpensAt(ticket);
  const tx =
    ticket.status === 'done'
      ? ((await db().from('transactions').select('final_price').eq('ticket_id', ticket.id).maybeSingle()).data as { final_price: number } | null)
      : null;

  return {
    loyalty: {
      hasPhone: !!ticket.client_phone,
      coins: points ? ((cust.data as { coins: number } | null)?.coins ?? null) : null,
      products: prods.error || !points ? [] : (prods.data as StoreProduct[]),
      reward: ticket.game_reward ?? null,
      feedbackDone: ticket.rating != null || ticket.coins_awarded != null || !!ticket.paid_mismatch,
      points,
      coinsAwarded: points ? (ticket.coins_awarded ?? null) : null,
      paidMismatch: !!ticket.paid_mismatch,
      canFeedback: ticket.status === 'done' && !!tx,
      visitCoins: !points ? 0 : ((visit.data ?? []) as { delta: number }[]).reduce((s, r) => s + Number(r.delta), 0),
    },
    games,
    // complaint ("réclamation"): null when migration 015 is not run
    complaint: compl.error
      ? null
      : {
          can: ['waiting', 'called', 'in_service', 'done'].includes(ticket.status),
          opensAt,
          sent: !!complaintRow,
          // the customer sees "قيد المراجعة" until the owner handles it
          status: complaintRow ? (complaintRow.status === 'resolved' ? 'resolved' : 'review') : null,
        },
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
      request_note: ticket.request_note ?? null,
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
  };
}
