import { randomInt } from 'crypto';
import { alamiConfig } from '@/config/alami.config';
import { barberDayOff, barberHours, blocksFor, dayBounds } from '@/lib/schedule';
import { estimateQueue, nextStartFor, pushPastBlocks, type EstimateResult } from '@/lib/queue';
import { addDays, businessDate, minutesOfDay, timeToMin, zonedTime } from '@/lib/time';
import type {
  Barber,
  Block,
  Branch,
  DayOff,
  PublicBarberDay,
  QueueTicket,
  ScheduleRule,
  ServiceBubble,
  SpecialOffer,
} from '@/lib/types';
import { db, must } from './supabase';
import { messages, notify } from './push';
import { HttpError } from './http';
import { getSetting } from './settings';
import { ensureCustomer } from './loyalty';

const MIN = 60_000;
// All columns (so new ones like grace_minutes appear without code changes); secrets are stripped.
const BARBER_COLS = '*';
function publicBarber(row: Record<string, unknown>): Barber {
  const rest = { ...row };
  for (const k of ['pin_hash', 'login_token', 'session_version', 'bank_login', 'bank_pin_hash', 'bank_version', 'bank_fails', 'bank_locked_until']) delete rest[k];
  return rest as unknown as Barber;
}

// Business day (rolls over at alamiConfig.businessDayStartsAt, not at midnight)
export const today = () => businessDate();
export const tomorrow = () => addDays(businessDate(), 1);

/** Start of the running salon counter: the last 08:00 (barber workspace only, never the bank). */
export function counterStart(now = Date.now()) {
  const at = timeToMin(alamiConfig.payout.counterResetsAt);
  const t = zonedTime(today(), at).getTime();
  return now >= t ? t : zonedTime(addDays(today(), -1), at).getTime();
}

// ---------------------------------------------------------------------------
// Loaders
// ---------------------------------------------------------------------------
export async function getBranchBySlug(slug: string): Promise<Branch> {
  const b = must(await db().from('branches').select('*').eq('slug', slug).eq('is_active', true).maybeSingle());
  if (!b) throw new HttpError(404, 'NOT_FOUND');
  return b as Branch;
}

export async function getBranch(id: string): Promise<Branch> {
  const b = must(await db().from('branches').select('*').eq('id', id).maybeSingle());
  if (!b) throw new HttpError(404, 'NOT_FOUND');
  return b as Branch;
}

export async function getBarber(id: string): Promise<Barber> {
  const b = must(await db().from('barbers').select(BARBER_COLS).eq('id', id).maybeSingle()) as Record<string, unknown> | null;
  if (!b) throw new HttpError(404, 'NOT_FOUND');
  return publicBarber(b);
}

export async function getBranchCatalog(branchId: string) {
  // merged services (owner setting): every salon offers the services of all salons
  const merged = (await getSetting('merge_services')) === true;
  const sq = db().from('service_bubbles').select('*').eq('is_active', true).order('sort_order');
  const [services, offers] = await Promise.all([
    merged ? sq : sq.eq('branch_id', branchId),
    db().from('special_offers').select('*').eq('branch_id', branchId).eq('is_active', true).order('created_at'),
  ]);
  let list = must(services) as ServiceBubble[];
  if (merged) {
    // same service in two salons → shown once (this salon's version first)
    const seen = new Set<string>();
    list = [...list.filter((s) => s.branch_id === branchId), ...list.filter((s) => s.branch_id !== branchId)].filter((s) => {
      const k = (s.name_darja || '').trim().toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).sort((a, b) => a.sort_order - b.sort_order);
  }
  return { services: list, offers: must(offers) as SpecialOffer[] };
}

export interface BarberDay {
  barber: Barber;
  date: string;
  tickets: QueueTicket[];
  rules: ScheduleRule[];
  daysOff: DayOff[];
  dayOff: DayOff | undefined;
  blocks: Block[];
  openAt: number;
  closeAt: number;
  est: EstimateResult;
}

/** Mark called clients that exceeded the grace period as no-show (number freed for recycling). */
let lastExpire = 0;
/**
 * Expire called clients whose grace period (chosen by the barber, stored on the ticket) is over:
 * status → no_show, which clears them from the barber's queue and releases the customer's lock.
 * Runs in the DB every minute via pg_cron (migration 004) and here on every read/booking
 * (throttled). Expired clients get a push alert (deduped).
 */
export async function expireGrace(force = false) {
  if (!force && Date.now() - lastExpire < 10_000) return;
  lastExpire = Date.now();
  let rows: { id: string; barber_id: string; ticket_code: string; queue_number: number }[] = [];
  const res = await db().rpc('alami_expire_grace');
  if (!res.error) rows = (res.data ?? []) as typeof rows;
  else {
    // migration 004 not run yet: fall back to the global default grace
    const limit = new Date(Date.now() - alamiConfig.timing.graceMinutes * MIN).toISOString();
    const r = await db()
      .from('queue_tickets')
      .update({ status: 'no_show', cancelled_at: new Date().toISOString() })
      .eq('status', 'called')
      .lt('called_at', limit)
      .select('id,barber_id,ticket_code,queue_number');
    rows = (r.data ?? []) as typeof rows;
  }
  if (rows.length) {
    await Promise.allSettled(rows.map((x) => notify({ ticketId: x.id }, { ...messages.noShow(x.queue_number), url: `/ticket/${x.ticket_code}` }, `noshow:${x.id}`)));
  }
}

async function sweepNoShows(barberIds: string[], date: string) {
  if (!barberIds.length || date !== today()) return;
  await expireGrace();
}

/** Load + estimate the day for several barbers of one branch in 4 queries. */
export async function loadBarberDays(branch: Branch, barbers: Barber[], date: string): Promise<BarberDay[]> {
  const ids = barbers.map((b) => b.id);
  if (!ids.length) return [];
  await sweepNoShows(ids, date);
  const [t, r, d] = await Promise.all([
    db().from('queue_tickets').select('*').in('barber_id', ids).eq('service_date', date).in('status', ['waiting', 'called', 'in_service']),
    db().from('barber_schedule_rules').select('*').in('barber_id', ids).eq('is_active', true),
    db().from('barber_days_off').select('*').in('barber_id', ids).gte('end_date', today()).order('start_date'),
  ]);
  const tickets = must(t) as QueueTicket[];
  const rules = must(r) as ScheduleRule[];
  const daysOff = must(d) as DayOff[];
  const now = Date.now();

  return barbers.map((barber) => {
    const bt = tickets.filter((x) => x.barber_id === barber.id);
    const br = rules.filter((x) => x.barber_id === barber.id);
    const bd = daysOff.filter((x) => x.barber_id === barber.id);
    // his own working hours (migration 016) or the salon's
    const hours = barberHours(barber, branch, date);
    const { openAt, closeAt } = dayBounds(hours, date);
    const blocks = blocksFor(br, hours, date);
    const est = estimateQueue({ tickets: bt, now, openAt, closeAt, blocks });
    return { barber, date, tickets: bt, rules: br, daysOff: bd, dayOff: barberDayOff(barber, bd, date), blocks, openAt, closeAt, est };
  });
}

export async function loadBarberDay(barber: Barber, branch: Branch, date: string): Promise<BarberDay> {
  return (await loadBarberDays(branch, [barber], date))[0];
}

/** Persist live estimates on tickets (current + early possible). */
export async function recalcBarber(barberId: string, date: string = today()) {
  const barber = await getBarber(barberId);
  const branch = await getBranch(barber.branch_id);
  const day = await loadBarberDay(barber, branch, date);
  await Promise.all(
    day.tickets.map((t) => {
      const e = day.est.estimates[t.id];
      if (!e) return null;
      const cur = new Date(e.startAt).toISOString();
      const early = new Date(e.earlyAt).toISOString();
      const patch: Record<string, string> = {};
      if (t.current_estimated_at !== cur) patch.current_estimated_at = cur;
      if (t.early_possible_at !== early) patch.early_possible_at = early;
      if (!t.base_estimated_at) patch.base_estimated_at = cur;
      return Object.keys(patch).length ? db().from('queue_tickets').update(patch).eq('id', t.id) : null;
    }),
  );
  return day;
}

// ---------------------------------------------------------------------------
// Visibility, cutoffs and slots
// ---------------------------------------------------------------------------
export function barberVisibleOn(day: BarberDay, forBooking = false): boolean {
  const b = day.barber;
  if (!b.is_active || b.is_frozen || day.dayOff) return false;
  if (forBooking) return true;
  return b.is_present_today && b.chair_status !== 'closed';
}

/** Inside this barber's working hours right now? Outside them customers book tomorrow instead. */
export function inWorkingHours(day: BarberDay, now = Date.now()): boolean {
  return now >= day.openAt && now < day.closeAt;
}

/** Last instant a new client may START today (closing or away block minus buffer). */
export function intakeCutoff(day: BarberDay): number {
  const away = day.blocks.find((b) => b.kind === 'away');
  const awayCut = away ? away.start - alamiConfig.timing.awayBufferMinutes * MIN : Infinity;
  return Math.min(day.closeAt, awayCut);
}

/** Booking for tomorrow: open at any time of the day when the salon allows it. */
export function bookingOpen(branch: Branch): boolean {
  return branch.next_day_booking_enabled;
}

/** Approximate next-day slots for a barber. */
export function computeSlots(day: BarberDay, branch: Branch): number[] {
  if (!barberVisibleOn(day, true)) return [];
  const step = branch.default_slot_minutes * MIN;
  const dur = alamiConfig.timing.serviceDefaultMinutes * MIN;
  const cutoff = intakeCutoff(day);
  // what is already booked that day (estimated start → end of each ticket)
  const busy = day.est.ordered.map((id) => day.est.estimates[id]).filter(Boolean);
  const slots: number[] = [];
  for (let s = day.openAt; s + dur <= day.closeAt; s += step) {
    if (s >= cutoff) break;
    if (pushPastBlocks(s, dur, day.blocks) !== s) continue; // overlaps a rest / away time
    if (busy.some((e) => e.startAt < s + dur && e.endAt > s)) continue; // overlaps a booking
    slots.push(s);
  }
  return slots;
}

/** Would a new block overlap clients that are already queued today? */
export function blockConflicts(day: BarberDay, start: number, end: number): boolean {
  return day.est.ordered.some((id) => {
    const e = day.est.estimates[id];
    return e && e.startAt < end && e.endAt > start;
  });
}

// ---------------------------------------------------------------------------
// Tickets
// ---------------------------------------------------------------------------
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newTicketCode(len = 8): string {
  let s = '';
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return s;
}

async function nextQueueNumber(barberId: string, date: string): Promise<number> {
  const rows = must(
    await db().from('queue_tickets').select('queue_number,status').eq('barber_id', barberId).eq('service_date', date),
  ) as { queue_number: number; status: string }[];
  const used = new Set(rows.filter((r) => !['cancelled', 'no_show'].includes(r.status)).map((r) => r.queue_number));
  if (alamiConfig.timing.recycleQueueNumbers) {
    let n = 1;
    while (used.has(n)) n++;
    return n;
  }
  return rows.reduce((m, r) => Math.max(m, r.queue_number), 0) + 1;
}

/**
 * The saved prize (won without a turn) that comes with this ticket: the one the customer
 * picked when they have several, otherwise their only one / the oldest. The others stay saved.
 */
async function takeSavedReward(customerId: string, chosenId?: string): Promise<{ id: string; reward: unknown } | null> {
  let q = db().from('customer_rewards').select('id,reward').eq('customer_id', customerId).eq('status', 'saved');
  if (chosenId) q = q.eq('id', chosenId);
  const r = await q.order('created_at').limit(1);
  if (r.error) return null; // migration 012 not run
  if (!r.data?.length) return chosenId ? takeSavedReward(customerId) : null; // stale choice → default
  return r.data[0] as { id: string; reward: unknown };
}
async function markRewardUsed(id: string, ticketId: string) {
  await db().from('customer_rewards').update({ status: 'used', used_at: new Date().toISOString(), ticket_id: ticketId }).eq('id', id).eq('status', 'saved');
}

async function uniqueCode() {
  let code = newTicketCode();
  for (let i = 0; i < 3; i++) {
    const exists = must(await db().from('queue_tickets').select('id').eq('ticket_code', code).maybeSingle());
    if (!exists) break;
    code = newTicketCode();
  }
  return code;
}

/** Insert a ticket; columns from migration 009 are dropped when it has not been run yet. */
async function insertTicket(row: Record<string, unknown>) {
  const r = await db().from('queue_tickets').insert(row).select('*').single();
  if (r.error && /customer_id|request_note|queue_tickets_status_check|column/.test(r.error.message)) {
    if (row.status === 'requested') throw new HttpError(503, 'MIGRATION_009_REQUIRED');
    const { customer_id: _c, request_note: _n, game_reward: _g, ...rest } = row;
    void _c;
    void _n;
    void _g;
    return must(await db().from('queue_tickets').insert(rest).select('*').single());
  }
  return must(r);
}

/**
 * Approve an after-hours request: it joins the END of that day's queue with a number
 * (today if the shop is open, otherwise the day it was requested for).
 */
export async function approveRequest(ticketId: string, barberId?: string) {
  let q = db().from('queue_tickets').select('*').eq('id', ticketId).eq('status', 'requested');
  if (barberId) q = q.eq('barber_id', barberId);
  const t = must(await q.maybeSingle()) as QueueTicket | null;
  if (!t) throw new HttpError(404, 'NOT_FOUND');
  const date = t.service_date < today() ? today() : t.service_date;
  const number = await nextQueueNumber(t.barber_id, date);
  must(
    await db()
      .from('queue_tickets')
      .update({ status: 'waiting', queue_number: number, service_date: date, sort_at: new Date().toISOString() })
      .eq('id', t.id)
      .eq('status', 'requested')
      .select('id'),
  );
  await recalcBarber(t.barber_id, date);
  await notify({ ticketId: t.id }, { ...messages.requestApproved(number, date === today()), url: `/ticket/${t.ticket_code}` }, `req-ok:${t.id}`);
  return { number, date };
}

export async function rejectRequest(ticketId: string, barberId?: string) {
  // 'rejected' (migration 012) – never added to the queue; older databases fall back to 'cancelled'
  const run = (status: string) => {
    let q = db().from('queue_tickets').update({ status, cancelled_at: new Date().toISOString() }).eq('id', ticketId).eq('status', 'requested');
    if (barberId) q = q.eq('barber_id', barberId);
    return q.select('id,ticket_code');
  };
  let res = await run('rejected');
  if (res.error && /status_check/.test(res.error.message)) res = await run('cancelled');
  const rows = must(res) as { id: string; ticket_code: string }[];
  if (!rows.length) throw new HttpError(404, 'NOT_FOUND');
  await notify({ ticketId: rows[0].id }, { ...messages.requestRejected(), url: `/ticket/${rows[0].ticket_code}` }, `req-no:${rows[0].id}`);
}

/** Duration + expected price from selected bubbles / offer. */
export function priceAndDuration(serviceIds: string[], offerId: string | null, services: ServiceBubble[], offers: SpecialOffer[]) {
  const offer = offerId ? offers.find((o) => o.id === offerId) : undefined;
  const chosen = services.filter((s) => serviceIds.includes(s.id));
  if (offer) {
    return {
      offer,
      serviceIds: offer.included_service_ids?.length ? offer.included_service_ids : chosen.map((s) => s.id),
      duration: offer.duration_minutes || alamiConfig.timing.serviceDefaultMinutes,
      price: Number(offer.price),
      description: offer.title_darja,
    };
  }
  const duration = chosen.reduce((a, s) => a + s.duration_minutes, 0) || alamiConfig.timing.serviceDefaultMinutes;
  return {
    offer: undefined,
    serviceIds: chosen.map((s) => s.id),
    duration,
    price: chosen.reduce((a, s) => a + Number(s.price), 0),
    description: chosen.map((s) => s.name_darja).join(' + '),
  };
}

export interface CreateTicketInput {
  barberId: string;
  name: string;
  phone?: string;
  serviceIds: string[];
  offerId: string | null;
  isWalkIn?: boolean;
  /** epoch ms for a next-day booking */
  slotAt?: number | null;
  /** Barber adding a walk-in may exceed the cutoff. */
  byStaff?: boolean;
  /** Client device id – one active ticket per device. */
  deviceId?: string | null;
  /** Ticket being replaced (barber switch) – ignored by the device check. */
  replacingTicketId?: string;
  /** After hours / full: a request ("طلب") the barber or owner must approve. */
  request?: boolean;
  requestNote?: string;
  /** which saved prize to apply (when the customer has several) */
  rewardId?: string;
}

export async function createTicket(input: CreateTicketInput) {
  // An expired (grace over) ticket must not block a new booking.
  await expireGrace(true);
  if (input.deviceId) {
    let q = db()
      .from('queue_tickets')
      .select('ticket_code')
      .eq('device_id', input.deviceId)
      .gte('service_date', today())
      .in('status', ['requested', 'waiting', 'called', 'in_service'])
      .limit(1);
    if (input.replacingTicketId) q = q.neq('id', input.replacingTicketId);
    const existing = must(await q) as { ticket_code: string }[];
    if (existing.length) throw new HttpError(409, 'ALREADY_HAVE_TICKET', existing[0].ticket_code);
  }
  const barber = await getBarber(input.barberId);
  const branch = await getBranch(barber.branch_id);
  const { services, offers } = await getBranchCatalog(branch.id);
  const pd = priceAndDuration(input.serviceIds, input.offerId, services, offers);
  if (!pd.offer && !pd.serviceIds.length && !input.byStaff) throw new HttpError(400, 'PICK_SOMETHING');

  const customer = await ensureCustomer(input.phone, input.name); // welcome coins on first visit
  // a game prize won without a turn waits on the customer → it comes with this ticket
  const saved = customer && (await getSetting('points_enabled')) !== false ? await takeSavedReward(customer.id, input.rewardId) : null;

  // ---- after-hours / full: a request awaiting approval (never a hard block)
  if (input.request && !input.slotAt) {
    const td = await loadBarberDay(barber, branch, today());
    // before opening → today's session; after closing / no room today → next business day
    const date = Date.now() < td.openAt && !td.dayOff ? today() : tomorrow();
    const day = date === td.date ? td : await loadBarberDay(barber, branch, date);
    if (day.dayOff || !barber.is_active || barber.is_frozen) throw new HttpError(400, 'BARBER_UNAVAILABLE');
    const code = await uniqueCode();
    const row = {
      branch_id: branch.id,
      barber_id: barber.id,
      ticket_code: code,
      queue_number: 0, // numbered when approved
      service_date: date,
      client_name: input.name,
      client_phone: input.phone || null,
      device_id: input.deviceId || null,
      status: 'requested',
      sort_at: new Date().toISOString(),
      service_ids: pd.serviceIds,
      offer_id: pd.offer?.id ?? null,
      duration_minutes: pd.duration,
      expected_price: pd.price,
      request_note: input.requestNote || null,
      customer_id: customer?.id ?? null,
      ...(saved ? { game_reward: saved.reward } : {}),
    };
    const created = (await insertTicket(row)) as QueueTicket;
    if (saved) await markRewardUsed(saved.id, created.id);
    return { ticket: created, beyondCutoff: false };
  }

  const isBooking = !!input.slotAt;
  const date = isBooking ? tomorrow() : today();
  const day = await loadBarberDay(barber, branch, date);
  const now = Date.now();
  let start: number;

  if (isBooking) {
    // the barber's own booking (a verbal agreement): any time, no booking deadline / slot grid
    if (!input.byStaff) {
      if (!bookingOpen(branch)) throw new HttpError(400, 'BOOKING_CLOSED');
      const slots = computeSlots(day, branch);
      if (!slots.includes(input.slotAt!)) throw new HttpError(400, 'NO_SLOTS');
    }
    start = input.slotAt!;
  } else {
    if (!input.byStaff && !barberVisibleOn(day)) throw new HttpError(400, 'BARBER_UNAVAILABLE');
    if (day.dayOff && !input.byStaff) throw new HttpError(400, 'BARBER_UNAVAILABLE');
    if (!input.byStaff && !inWorkingHours(day)) throw new HttpError(400, 'SHOP_CLOSED');
    start = nextStartFor(day.est.queueEndsAt, now, day.openAt, pd.duration, day.blocks);
    if (!input.byStaff && start >= intakeCutoff(day)) throw new HttpError(400, 'QUEUE_FULL');
  }

  const number = await nextQueueNumber(barber.id, date);
  const code = await uniqueCode();

  const row = {
    branch_id: branch.id,
    barber_id: barber.id,
    ticket_code: code,
    queue_number: number,
    service_date: date,
    client_name: input.name,
    client_phone: input.phone || null,
    device_id: input.deviceId || null,
    is_walk_in: !!input.isWalkIn,
    is_booking: isBooking,
    requested_slot_at: isBooking ? new Date(start).toISOString() : null,
    sort_at: new Date(isBooking ? start : now).toISOString(),
    service_ids: pd.serviceIds,
    offer_id: pd.offer?.id ?? null,
    duration_minutes: pd.duration,
    expected_price: pd.price,
    base_estimated_at: new Date(start).toISOString(),
    current_estimated_at: new Date(start).toISOString(),
    customer_id: customer?.id ?? null,
    ...(saved ? { game_reward: saved.reward } : {}),
  };
  const created = (await insertTicket(row)) as QueueTicket;
  if (saved) await markRewardUsed(saved.id, created.id);
  await recalcBarber(barber.id, date);
  return { ticket: created, beyondCutoff: !isBooking && start >= intakeCutoff(day) };
}

// ---------------------------------------------------------------------------
// Public (anonymous) projections – NEVER include client names
// ---------------------------------------------------------------------------
export function toPublicDay(day: BarberDay): PublicBarberDay {
  const visible = barberVisibleOn(day);
  const nextFreeAt = nextStartFor(
    day.est.queueEndsAt,
    Date.now(),
    day.openAt,
    alamiConfig.timing.serviceDefaultMinutes,
    day.blocks,
  );
  return {
    id: day.barber.id,
    display_name: day.barber.display_name,
    chair_number: day.barber.chair_number,
    chair_status: day.barber.chair_status,
    available: visible,
    waitingCount: day.est.waitingCount,
    nextFreeAt,
    openAt: day.openAt,
    closeAt: day.closeAt,
    blocks: day.blocks,
    lastIntakeAt: intakeCutoff(day) - alamiConfig.timing.serviceDefaultMinutes * MIN,
    acceptingToday: visible && inWorkingHours(day) && nextFreeAt + alamiConfig.timing.serviceDefaultMinutes * MIN <= intakeCutoff(day),
    queue: day.est.ordered.map((id) => {
      const t = day.tickets.find((x) => x.id === id)!;
      const e = day.est.estimates[id];
      return {
        id: t.id,
        number: t.queue_number,
        status: t.status,
        startAt: e.startAt,
        endAt: e.endAt,
        earlyAt: e.earlyAt,
        duration: t.duration_minutes,
        isBooking: t.is_booking,
        isWalkIn: t.is_walk_in,
        beyondClosing: e.beyondClosing,
      };
    }),
  };
}

export async function getBranchBarbers(branchId: string): Promise<Barber[]> {
  return (
    must(await db().from('barbers').select(BARBER_COLS).eq('branch_id', branchId).eq('is_active', true).order('chair_number')) as Record<string, unknown>[]
  ).map(publicBarber);
}

// ---------------------------------------------------------------------------
// State guards: can this barber call / start / take walk-ins right now?
// ---------------------------------------------------------------------------
export type ServeBlock = 'SHOP_CLOSED' | 'DAY_OFF' | 'NOT_PRESENT' | 'ON_BREAK' | 'CHAIR_CLOSED' | 'FROZEN';

/**
 * Returns why serving is blocked, or null when allowed.
 * - walk-ins and calling / starting: from opening time on. After closing the barber can still
 *   add late customers and serve them (the business day only ends at businessDayStartsAt),
 *   so every paid service is recorded – revenue is never left untracked.
 */
export function serveBlock(day: BarberDay, branch: Branch, kind: 'call' | 'walkin', now = Date.now()): ServeBlock | null {
  void kind;
  const b = day.barber;
  if (b.is_frozen || !b.is_active) return 'FROZEN';
  // an early barber may start as soon as the salon or his own shift opens
  if (!branch.is_active || now < Math.min(day.openAt, dayBounds(branch, day.date).openAt)) return 'SHOP_CLOSED';
  if (day.dayOff) return 'DAY_OFF';
  if (!b.is_present_today) return 'NOT_PRESENT';
  if (b.chair_status === 'on_break') return 'ON_BREAK';
  if (b.chair_status === 'closed') return 'CHAIR_CLOSED';
  return null;
}

export function assertCanServe(day: BarberDay, branch: Branch, kind: 'call' | 'walkin') {
  const block = serveBlock(day, branch, kind);
  if (block) throw new HttpError(409, block);
}

/** First client in line (called or waiting) – the only one that may be called / started. */
export function queueHead(day: BarberDay): QueueTicket | undefined {
  for (const id of day.est.ordered) {
    const t = day.tickets.find((x) => x.id === id);
    if (t && (t.status === 'called' || t.status === 'waiting')) return t;
  }
  return undefined;
}
