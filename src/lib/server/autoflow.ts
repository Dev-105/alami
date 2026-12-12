import { alamiConfig } from '@/config/alami.config';
import { flowSteps } from '@/lib/autoflow';
import { addDays } from '@/lib/time';
import type { Barber, Branch, QueueTicket } from '@/lib/types';
import { refundLate } from './attendance';
import { completeTicket } from './complete';
import { expireGrace, loadBarberDays, recalcBarber, today, type BarberDay } from './data';
import { getFeatures } from './features';
import { messages, notify, ticketUrl } from './push';
import { notifyQueueProgress } from './pushEvents';
import { db } from './supabase';

const MIN = 60_000;
let last = 0;
let running: Promise<void> | null = null;

/**
 * Time-based work: "your turn is close" alerts, forgotten Start / Finish, late holds to give back.
 * Runs at most once a minute per server instance, on normal reads of the app AND from
 * /api/cron/tick (so it also works while nobody has the app open). Never throws.
 */
export async function sweep(force = false): Promise<void> {
  if (running) return running;
  if (!force && Date.now() - last < 60_000) return;
  last = Date.now();
  running = run()
    .catch((e) => console.error('[alami] sweep', e))
    .finally(() => {
      running = null;
    });
  return running;
}

async function run() {
  await expireGrace(true);
  await refundLate(); // late holds are always given back, even if the switch was turned off since

  const r = await db()
    .from('queue_tickets')
    .select('*')
    .in('status', ['waiting', 'called', 'in_service'])
    .lte('service_date', today())
    .gte('service_date', addDays(today(), -7));
  const open = (r.data ?? []) as QueueTicket[];
  if (r.error || !open.length) return;
  const { auto } = await getFeatures();

  // left over from an earlier day: never stay "in the queue"
  if (auto) {
    for (const t of open.filter((x) => x.service_date < today())) {
      if (t.status !== 'in_service') await autoClose(t, false);
      else if (t.service_date < addDays(today(), -1)) {
        // too old to guess a sale: closed without money
        await db().from('queue_tickets').update({ status: 'cancelled', cancelled_at: new Date().toISOString(), auto_closed: true }).eq('id', t.id).eq('status', 'in_service');
      } else {
        const end = new Date(t.started_at ?? t.created_at).getTime() + (t.duration_minutes + alamiConfig.autoFlow.finishAfterMinutes) * MIN;
        if (Date.now() >= end) await autoComplete(t); // a cut that runs past midnight is left to finish
      }
    }
  }

  const mine = open.filter((x) => x.service_date === today());
  if (!mine.length) return;
  const ids = [...new Set(mine.map((t) => t.barber_id))];
  const [bb, br, act] = await Promise.all([
    db().from('barbers').select('*').in('id', ids),
    db().from('branches').select('*'),
    db().from('queue_tickets').select('*').in('barber_id', ids).eq('service_date', today()).in('status', ['done', 'no_show']),
  ]);
  if (bb.error || br.error) return;
  const finished = (act.data ?? []) as (QueueTicket & { finished_at: string | null; cancelled_at: string | null; auto_closed?: boolean })[];
  for (const branch of br.data as Branch[]) {
    const days = await loadBarberDays(branch, (bb.data as Barber[]).filter((b) => b.branch_id === branch.id), today());
    for (const day of days) {
      await approaching(day);
      if (auto) await forgotten(day, finished.filter((t) => t.barber_id === day.barber.id && !t.auto_closed));
    }
  }
}

/** Customer alert a few minutes before the expected time (once per ticket). */
async function approaching(day: BarberDay) {
  const now = Date.now();
  for (const t of day.tickets) {
    const e = day.est.estimates[t.id];
    if (t.status !== 'waiting' || !e) continue;
    const left = Math.round((e.startAt - now) / MIN);
    if (left <= alamiConfig.autoFlow.approachingMinutes)
      await notify({ ticketId: t.id }, { ...messages.approaching(t.queue_number, Math.max(1, left), day.barber.display_name), url: ticketUrl(t.ticket_code) }, `soon:${t.id}`);
  }
}

async function forgotten(day: BarberDay, finished: { finished_at: string | null; cancelled_at: string | null }[]) {
  const b = day.barber;
  const steps = flowSteps({
    now: Date.now(),
    openAt: day.openAt,
    closeAt: day.closeAt,
    blocks: day.blocks,
    lastActivityAt: finished.reduce((m, x) => Math.max(m, new Date(x.finished_at ?? x.cancelled_at ?? 0).getTime()), 0),
    onBreak: b.chair_status === 'on_break',
    working: b.is_present_today && b.chair_status === 'available' && !day.dayOff,
    tickets: day.est.ordered.map((id) => day.tickets.find((t) => t.id === id)!).filter(Boolean),
  });
  for (const s of steps) {
    const t = day.tickets.find((x) => x.id === s.id)!;
    if (s.do === 'complete') await autoComplete(t);
    else if (s.do === 'close') await autoClose(t, true);
    else {
      const m = { alert_finish: messages.forgotFinish, alert_start: messages.forgotStart, alert_grace: messages.graceEnding }[s.do];
      // the grace alert belongs to one call: calling the same client again alerts again
      await notify({ barberId: b.id }, m(t.client_name, t.queue_number), `${s.do}:${t.id}${s.do === 'alert_grace' ? `:${t.called_at}` : ''}`);
    }
  }
}

/** Barber forgot "سالا": finished at the normal price; barber and owner are asked to check it. */
async function autoComplete(t: QueueTicket) {
  // claim the ticket first, so two servers can never complete it together
  const claim = await db().from('queue_tickets').update({ auto_closed: true }).eq('id', t.id).eq('status', 'in_service').eq('auto_closed', false).select('id');
  if (claim.error || !claim.data?.length) return;
  try {
    const { txId, price } = await completeTicket(t, { prizeApplied: !!t.game_reward, reason: 'إنهاء تلقائي' });
    // a turn left open overnight belongs to the day it was done
    if (t.service_date < today()) await db().from('transactions').update({ business_date: t.service_date }).eq('id', txId);
    const b = (await db().from('barbers').select('display_name').eq('id', t.barber_id).maybeSingle()).data as { display_name: string } | null;
    const msg = messages.autoCompleted(t.client_name, price, b?.display_name ?? '');
    await notify({ barberId: t.barber_id }, msg, `auto-done:${t.id}`);
    await notify({ owner: true }, { ...msg, url: '/admin#logs' }, `auto-done-owner:${t.id}`);
  } catch (e) {
    await db().from('queue_tickets').update({ auto_closed: false }).eq('id', t.id).eq('status', 'in_service');
    console.error('[alami] auto complete', t.id, e);
  }
}

/** Barber never pressed "بدا": out of the queue, no money recorded. The barber can bring it back. */
async function autoClose(t: QueueTicket, alert: boolean) {
  const r = await db()
    .from('queue_tickets')
    .update({ status: 'no_show', cancelled_at: new Date().toISOString(), auto_closed: true })
    .eq('id', t.id)
    .in('status', ['waiting', 'called'])
    .select('id');
  if (r.error || !r.data?.length || !alert) return;
  await recalcBarber(t.barber_id, t.service_date);
  await notify({ ticketId: t.id }, { ...messages.autoClosedClient(t.queue_number), url: ticketUrl(t.ticket_code) }, `auto-close:${t.id}`);
  await notify({ barberId: t.barber_id }, messages.autoClosed(t.client_name, t.queue_number), `auto-close-barber:${t.id}`);
  await notifyQueueProgress(t.barber_id);
}
