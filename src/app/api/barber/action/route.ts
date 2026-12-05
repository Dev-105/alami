import { handler, HttpError, numv, ok, requireBarberCtx, str } from '@/lib/server/http';
import { db, must } from '@/lib/server/supabase';
import {
  expireGrace,
  assertCanServe,
  queueHead,
  blockConflicts,
  createTicket,
  getBarber,
  getBranch,
  getBranchCatalog,
  loadBarberDay,
  priceAndDuration,
  recalcBarber,
  today,
  tomorrow,
  approveRequest,
  rejectRequest,
} from '@/lib/server/data';
import { addDays, timeToMin, zonedTime } from '@/lib/time';
import { alamiConfig } from '@/config/alami.config';
import { messages, notify, ticketUrl } from '@/lib/server/push';
import { notifyQueueProgress } from '@/lib/server/pushEvents';
import type { QueueTicket, Transaction } from '@/lib/types';
import { prizeMath } from '@/lib/prize';
import { applyCoins, ensureCustomer } from '@/lib/server/loyalty';
import { settleCredit } from '@/lib/server/credit';

export const dynamic = 'force-dynamic';

const TIME_RE = /^\d{2}:\d{2}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function myDay(barberId: string) {
  const barber = await getBarber(barberId);
  const branch = await getBranch(barber.branch_id);
  const day = await loadBarberDay(barber, branch, today());
  return { ...day, branch };
}

async function ownTicket(barberId: string, ticketId: string): Promise<QueueTicket> {
  const t = must(await db().from('queue_tickets').select('*').eq('id', ticketId).eq('barber_id', barberId).maybeSingle());
  if (!t) throw new HttpError(404, 'NOT_FOUND');
  return t as QueueTicket;
}

export const POST = handler(async (req: Request) => {
  // byOwner = the owner working as this barber (owner work mode): same rules, no self-alerts
  const { id: barberId, byOwner } = await requireBarberCtx();
  const body = await req.json().catch(() => ({}));
  const type = str(body.type, 40);
  const now = new Date().toISOString();

  switch (type) {
    // ---------------- chair & presence
    // Chair status and presence are kept consistent:
    //   available ⇒ present and not on a day off; absent ⇒ chair closed;
    //   no break / close / absence while a client is in the chair.
    case 'chair_status': {
      const status = str(body.status, 20);
      if (!['available', 'on_break', 'closed'].includes(status)) throw new HttpError(400, 'BAD_REQUEST');
      const day = await myDay(barberId);
      if (status !== 'available' && day.tickets.some((t) => t.status === 'in_service')) throw new HttpError(409, 'FINISH_CURRENT_FIRST');
      if (status === 'available' && day.dayOff) throw new HttpError(409, 'DAY_OFF');
      await db()
        .from('barbers')
        .update(status === 'available' ? { chair_status: status, is_present_today: true } : { chair_status: status })
        .eq('id', barberId);
      // Closing the chair → whatever is left of today's hidden bonus pool is added to the last service.
      if (status === 'closed') await db().rpc('flush_bonus_pool', { p_barber_id: barberId, p_date: today() });
      return ok({ ok: true });
    }
    case 'set_grace': {
      const minutes = Math.round(numv(body.minutes));
      if (!(alamiConfig.timing.graceOptions as readonly number[]).includes(minutes)) throw new HttpError(400, 'BAD_REQUEST');
      must(await db().from('barbers').update({ grace_minutes: minutes }).eq('id', barberId).select('id'));
      // also applies right away to the client currently called
      await db().from('queue_tickets').update({ grace_minutes: minutes }).eq('barber_id', barberId).eq('status', 'called');
      await expireGrace(true); // if the new, shorter grace is already over → expire now
      await recalcBarber(barberId);
      return ok({ ok: true });
    }
    case 'set_present': {
      const present = !!body.present;
      if (!present) {
        const day = await myDay(barberId);
        if (day.tickets.some((t) => t.status === 'in_service')) throw new HttpError(409, 'FINISH_CURRENT_FIRST');
        await db().from('barbers').update({ is_present_today: false, chair_status: 'closed' }).eq('id', barberId);
      } else {
        await db().from('barbers').update({ is_present_today: true }).eq('id', barberId);
      }
      return ok({ ok: true });
    }

    // ---------------- queue flow (strictly sequential: only the head of the line)
    case 'call_next': {
      const day = await myDay(barberId);
      assertCanServe(day, day.branch, 'call');
      const head = queueHead(day);
      if (!head) throw new HttpError(400, 'EMPTY');
      if (head.status === 'called') throw new HttpError(409, 'ALREADY_CALLED');
      // The barber's chosen grace is frozen on this call; expiry then runs by itself.
      const grace = day.barber.grace_minutes ?? alamiConfig.timing.graceMinutes;
      const upd = await db().from('queue_tickets').update({ status: 'called', called_at: now, grace_minutes: grace }).eq('id', head.id);
      if (upd.error) await db().from('queue_tickets').update({ status: 'called', called_at: now }).eq('id', head.id); // before migration 004
      await recalcBarber(barberId);
      await notifyQueueProgress(barberId); // "your turn" + "you're next"
      return ok({ ok: true });
    }
    case 'start': {
      const day = await myDay(barberId);
      assertCanServe(day, day.branch, 'call');
      if (day.tickets.some((t) => t.status === 'in_service')) throw new HttpError(409, 'ALREADY_IN_SERVICE');
      const head = queueHead(day);
      // Only the client at the head of the line can be started – no skipping ahead.
      if (!head || head.id !== str(body.ticketId, 64)) throw new HttpError(409, 'NOT_NEXT_IN_LINE');
      await db().from('queue_tickets').update({ status: 'in_service', started_at: now, called_at: head.called_at ?? now }).eq('id', head.id);
      await recalcBarber(barberId);
      await notifyQueueProgress(barberId);
      return ok({ ok: true });
    }
    case 'no_show': {
      const t = await ownTicket(barberId, str(body.ticketId, 64));
      if (t.status !== 'called' || !t.called_at) throw new HttpError(400, 'TICKET_NOT_ACTIVE');
      const graceEnd = new Date(t.called_at).getTime() + (t.grace_minutes ?? alamiConfig.timing.graceMinutes) * 60_000;
      if (Date.now() < graceEnd) throw new HttpError(400, 'GRACE_NOT_OVER');
      await db().from('queue_tickets').update({ status: 'no_show', cancelled_at: now }).eq('id', t.id);
      await recalcBarber(barberId);
      await notify({ ticketId: t.id }, { ...messages.noShow(t.queue_number), url: ticketUrl(t.ticket_code) }, `noshow:${t.id}`);
      await notifyQueueProgress(barberId);
      return ok({ ok: true });
    }
    case 'cancel_ticket': {
      const t = await ownTicket(barberId, str(body.ticketId, 64));
      if (!['waiting', 'called', 'in_service'].includes(t.status)) throw new HttpError(400, 'TICKET_NOT_ACTIVE');
      await db().from('queue_tickets').update({ status: 'cancelled', cancelled_at: now }).eq('id', t.id);
      await recalcBarber(barberId, t.service_date);
      await notify({ ticketId: t.id }, { ...messages.removedByBarber(t.queue_number), url: ticketUrl(t.ticket_code) }, `removed:${t.id}`);
      await notifyQueueProgress(barberId);
      return ok({ ok: true });
    }
    case 'complete': {
      const t = await ownTicket(barberId, str(body.ticketId, 64));
      const { services, offers } = await getBranchCatalog(t.branch_id);
      const serviceIds: string[] = Array.isArray(body.serviceIds) ? body.serviceIds.map((x: unknown) => str(x, 64)) : t.service_ids;
      const offerId = body.offerId === undefined ? t.offer_id : str(body.offerId, 64) || null;
      const pd = priceAndDuration(serviceIds, offerId, services, offers);
      const collected = numv(body.finalPrice);
      // Barbers no longer enter tips; the owner's hidden bonus pool is applied in SQL.
      if (!Number.isFinite(collected) || collected < 0) throw new HttpError(400, 'INVALID_AMOUNT');
      // A game prize applied at the chair: the customer pays less (`collected`), the service is
      // recorded at full value (commission unchanged) and the gift's worth goes to expenses.
      const prize = body.prizeApplied ? (t.game_reward ?? null) : null;
      // credit ("نوار"): the customer pays later – check the columns exist BEFORE completing
      const credit = body.credit === true;
      if (credit) {
        const probe = await db().from('transactions').select('is_credit').limit(1);
        if (probe.error) throw new HttpError(503, 'MIGRATION_013_REQUIRED');
        const probe15 = await db().from('transactions').select('credit_held').limit(1);
        if (probe15.error) throw new HttpError(503, 'MIGRATION_015_REQUIRED');
      }
      const pm = prizeMath(prize, pd.price);
      const finalPrice = Math.round((collected + (pm?.addBack ?? 0)) * 100) / 100;
      const txId = must(
        await db().rpc('complete_ticket', {
          p_ticket_id: t.id,
          p_service_ids: pd.serviceIds,
          p_offer_id: pd.offer?.id ?? null,
          p_description: pd.description || '—',
          p_expected: pd.price,
          p_final: finalPrice,
          p_baksheesh: 0,
          p_reason: str(body.reason, 300) || null,
          p_tip_to_wallet: alamiConfig.money.baksheeshToWallet,
        }),
      );
      await recalcBarber(barberId);
      // +15 points after EVERY completed cut (on top of service and game points). A turn added by
      // the barber with a phone but no customer yet gets its customer here, so no visit is missed.
      if (alamiConfig.loyalty.visitCoins > 0) {
        let customerId = t.customer_id ?? null;
        if (!customerId && (t.client_phone || body.creditPhone)) {
          const c = await ensureCustomer(t.client_phone || str(body.creditPhone, 20), t.client_name);
          if (c) {
            customerId = c.id;
            await db().from('queue_tickets').update({ customer_id: c.id }).eq('id', t.id);
          }
        }
        if (customerId) {
          await applyCoins(customerId, alamiConfig.loyalty.visitCoins, 'visit', t.id, null).catch((e) => console.error('[alami] visit coins', e));
        }
      }
      if (credit) {
        must(
          await db()
            .from('transactions')
            .update({ is_credit: true, credit_phone: str(body.creditPhone, 20) || t.client_phone || null })
            .eq('id', String(txId))
            .select('id'),
        );
        // credit ("نوار"): the barber gets nothing yet – his share is held until the credit is paid
        must(await db().rpc('credit_hold', { p_tx: String(txId) }));
      }
      if (prize && pm && pm.worth > 0) {
        const row = {
          branch_id: t.branch_id,
          barber_id: null,
          description: `جائزة لعبة: ${prize.label} · ${t.client_name} (#${t.queue_number})`.slice(0, 120),
          category: 'loyalty',
          amount: pm.worth,
          paid_by: 'owner',
        };
        let ins = await db().from('shop_expenses').insert({ ...row, created_by: 'owner' }).select('id').single();
        if (ins.error && /created_by/.test(ins.error.message)) ins = await db().from('shop_expenses').insert(row).select('id').single();
        if (ins.error) console.error('[alami] prize expense', ins.error.message);
      }
      if (finalPrice < pd.price) {
        // owner sees discounts given at the chair
        const barber = await getBarber(barberId);
        if (!byOwner) await notify({ owner: true }, messages.ownerDiscount(barber.display_name, pd.price, finalPrice, str(body.reason, 300) || null), `discount:${txId}`);
      }
      await notifyQueueProgress(barberId);
      return ok({ ok: true, txId });
    }
    // ---------------- credit ("نوار"): the barber marks HIS OWN credit as paid
    case 'settle_credit': {
      const barber = await getBarber(barberId);
      const txId = str(body.txId, 64);
      const own = must(await db().from('transactions').select('id').eq('id', txId).eq('barber_id', barberId).eq('is_credit', true).is('credit_settled_at', null)) as { id: string }[];
      if (!own.length) throw new HttpError(404, 'NOT_FOUND');
      // paid → the held share goes into the barber's wallet now
      const paid = await settleCredit(txId, byOwner ? 'owner' : `barber:${barber.display_name}`);
      await notify({ owner: true }, messages.creditPaid(barber.display_name, paid), `credit-paid:${txId}`).catch(() => null);
      return ok({ ok: true, paid });
    }

    // ---------------- products wallet: a sale adds, a stock purchase withdraws
    case 'product_move': {
      const barber = await getBarber(barberId);
      const kind = body.kind === 'purchase' ? 'purchase' : 'sale';
      const amount = Math.round(numv(body.amount) * 100) / 100;
      const name = str(body.name, 80);
      if (!name || !(amount > 0)) throw new HttpError(400, 'BAD_REQUEST');
      const r = await db()
        .from('product_moves')
        .insert({ branch_id: barber.branch_id, barber_id: byOwner ? null : barberId, kind, product_name: name, amount, note: str(body.note, 200) || null, created_by: byOwner ? 'owner' : 'barber' })
        .select('id');
      if (r.error && /product_moves/.test(r.error.message)) throw new HttpError(503, 'MIGRATION_013_REQUIRED');
      must(r);
      return ok({ ok: true });
    }

    case 'add_booking': {
      // barber books a customer for TOMORROW at a chosen time – no hours / deadline restriction
      const name = str(body.name, 60);
      const time = str(body.time, 5);
      if (!name || !TIME_RE.test(time)) throw new HttpError(400, 'BAD_REQUEST');
      const slotAt = zonedTime(tomorrow(), timeToMin(time)).getTime();
      const { ticket } = await createTicket({
        barberId,
        name,
        phone: str(body.phone, 20) || undefined,
        serviceIds: Array.isArray(body.serviceIds) ? body.serviceIds.map((x: unknown) => str(x, 64)) : [],
        offerId: str(body.offerId, 64) || null,
        slotAt,
        byStaff: true,
      });
      return ok({ code: ticket.ticket_code, number: ticket.queue_number });
    }
    case 'add_walkin': {
      const name = str(body.name, 60);
      if (!name) throw new HttpError(400, 'BAD_REQUEST');
      // the barber can always add a customer by hand (before opening, after closing, any state)
      const { ticket, beyondCutoff } = await createTicket({
        barberId,
        name,
        phone: str(body.phone, 20) || undefined,
        serviceIds: Array.isArray(body.serviceIds) ? body.serviceIds.map((x: unknown) => str(x, 64)) : [],
        offerId: str(body.offerId, 64) || null,
        isWalkIn: true,
        byStaff: true,
      });
      return ok({ code: ticket.ticket_code, number: ticket.queue_number, beyondCutoff });
    }

    // ---------------- after-hours requests ("طلب")
    case 'approve_request': {
      const r = await approveRequest(str(body.ticketId, 64), barberId);
      return ok({ ok: true, ...r });
    }
    case 'reject_request': {
      await rejectRequest(str(body.ticketId, 64), barberId);
      return ok({ ok: true });
    }

    // ---------------- schedule
    case 'add_rule': {
      const kind = body.kind === 'away_until_close' ? 'away_until_close' : 'break';
      const start = str(body.start, 5);
      const end = kind === 'break' ? str(body.end, 5) : null;
      if (!TIME_RE.test(start) || (kind === 'break' && (!end || !TIME_RE.test(end) || timeToMin(end) <= timeToMin(start))))
        throw new HttpError(400, 'BAD_REQUEST');
      const label = kind === 'away_until_close' ? 'away' : ['morning', 'lunch', 'evening', 'custom'].includes(body.label) ? body.label : 'custom';
      const days: number[] | null =
        Array.isArray(body.days) && body.days.length ? body.days.map(Number).filter((d: number) => d >= 0 && d <= 6) : null;
      const applyToday = !!body.applyToday;

      if (applyToday) {
        const barber = await getBarber(barberId);
        const branch = await getBranch(barber.branch_id);
        const day = await loadBarberDay(barber, branch, today());
        const s = zonedTime(today(), timeToMin(start)).getTime();
        const e = end ? zonedTime(today(), timeToMin(end)).getTime() : day.closeAt;
        // Away: also protect the 30–45 min buffer before leaving.
        const guardStart = kind === 'away_until_close' ? s - alamiConfig.timing.awayBufferMinutes * 60_000 : s;
        if (blockConflicts(day, guardStart, e)) throw new HttpError(409, 'BREAK_CONFLICT');
      }
      const row = must(
        await db()
          .from('barber_schedule_rules')
          .insert({
            barber_id: barberId,
            kind,
            label,
            start_time: start,
            end_time: end,
            days_of_week: days,
            effective_from: applyToday ? today() : tomorrow(),
          })
          .select('*')
          .single(),
      );
      if (applyToday) await recalcBarber(barberId);
      return ok({ rule: row });
    }
    case 'delete_rule': {
      const id = str(body.ruleId, 64);
      const r = must(await db().from('barber_schedule_rules').select('*').eq('id', id).eq('barber_id', barberId).maybeSingle()) as {
        effective_from: string;
      } | null;
      if (!r) throw new HttpError(404, 'NOT_FOUND');
      if (r.effective_from > today()) await db().from('barber_schedule_rules').delete().eq('id', id);
      else await db().from('barber_schedule_rules').update({ is_active: false, effective_to: addDays(today(), -1) }).eq('id', id);
      await recalcBarber(barberId);
      return ok({ ok: true });
    }

    // ---------------- days off
    case 'add_day_off': {
      const s = str(body.start, 10);
      const e = str(body.end, 10) || s;
      if (!DATE_RE.test(s) || !DATE_RE.test(e) || e < s || e < today()) throw new HttpError(400, 'BAD_REQUEST');
      const row = { barber_id: barberId, start_date: s, end_date: e, reason: str(body.reason, 120) || null };
      // editable later: same action with the day-off id updates it
      if (str(body.id, 64)) must(await db().from('barber_days_off').update(row).eq('id', str(body.id, 64)).eq('barber_id', barberId).select('id'));
      else await db().from('barber_days_off').insert(row);
      if (s <= today()) await db().from('barbers').update({ is_present_today: false, chair_status: 'closed' }).eq('id', barberId);
      return ok({ ok: true });
    }
    case 'delete_day_off': {
      await db().from('barber_days_off').delete().eq('id', str(body.id, 64)).eq('barber_id', barberId);
      return ok({ ok: true });
    }
    case 'return_now': {
      const d = today();
      const rows = must(
        await db().from('barber_days_off').select('*').eq('barber_id', barberId).lte('start_date', d).gte('end_date', d),
      ) as { id: string; start_date: string }[];
      for (const r of rows) {
        if (r.start_date < d) await db().from('barber_days_off').update({ end_date: addDays(d, -1) }).eq('id', r.id);
        else await db().from('barber_days_off').delete().eq('id', r.id);
      }
      await db().from('barbers').update({ is_present_today: true, chair_status: 'available' }).eq('id', barberId);
      return ok({ ok: true });
    }

    // ---------------- money
    case 'edit_price': {
      const tx = must(await db().from('transactions').select('*').eq('id', str(body.txId, 64)).eq('barber_id', barberId).maybeSingle()) as Transaction | null;
      if (!tx) throw new HttpError(404, 'NOT_FOUND');
      if (tx.business_date !== today()) throw new HttpError(403, 'ONLY_TODAY');
      const barber = await getBarber(barberId);
      must(
        await db().rpc('edit_transaction_price', {
          p_tx_id: tx.id,
          p_new_price: numv(body.newPrice),
          p_new_baksheesh: null,
          p_reason: str(body.reason, 300) || null,
          p_editor: byOwner ? `owner:${barber.display_name}` : `barber:${barber.display_name}`,
          p_tip_to_wallet: alamiConfig.money.baksheeshToWallet,
        }),
      );
      if (!byOwner && numv(body.newPrice) < Number(tx.final_price)) {
        await notify(
          { owner: true },
          messages.ownerDiscount(barber.display_name, Number(tx.final_price), numv(body.newPrice), str(body.reason, 300) || null),
          `edit:${tx.id}:${numv(body.newPrice)}`,
        );
      }
      return ok({ ok: true });
    }
    case 'add_expense': {
      const barber = await getBarber(barberId);
      const amount = numv(body.amount);
      const description = str(body.description, 120);
      if (!description || !(amount > 0)) throw new HttpError(400, 'BAD_REQUEST');
      // Expenses are ONE shared list per salon: what the owner enters here is the same row the
      // owner dashboard shows (paid by the owner, nothing to reimburse) – never a duplicate.
      const paidBy = byOwner ? 'owner' : ['shop_cash', 'barber_pocket'].includes(body.paidBy) ? body.paidBy : 'shop_cash';
      const category = (alamiConfig.expenses.categories as readonly string[]).includes(body.category) ? body.category : 'other';
      const row = { branch_id: barber.branch_id, barber_id: byOwner ? null : barberId, description, category, amount, paid_by: paidBy };
      let ins = await db().from('shop_expenses').insert({ ...row, created_by: byOwner ? 'owner' : 'barber' }).select('id').single();
      if (ins.error && /created_by/.test(ins.error.message)) ins = await db().from('shop_expenses').insert(row).select('id').single(); // migration 007 not run yet
      const exp = must(ins) as { id: string };
      if (!byOwner) await notify({ owner: true }, messages.ownerExpense(barber.display_name, description, amount, paidBy === 'barber_pocket'), `expense:${exp.id}`);
      return ok({ ok: true });
    }
  }
  throw new HttpError(400, 'UNKNOWN_ACTION');
});
