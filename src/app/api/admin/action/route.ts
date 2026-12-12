import { randomBytes } from 'crypto';
import { handler, HttpError, numv, ok, requireAdmin, str } from '@/lib/server/http';
import { db, must } from '@/lib/server/supabase';
import { approveRequest, rejectRequest, today } from '@/lib/server/data';
import { addDays } from '@/lib/time';
import { alamiConfig } from '@/config/alami.config';
import { messages, notify } from '@/lib/server/push';
import { addCatalog } from '@/lib/server/catalog';
import { applyCoins, ensureCustomer, serviceCoins } from '@/lib/server/loyalty';
import { confirmRedemption } from '@/lib/server/redemptions';
import { settleCredit } from '@/lib/server/credit';
import { clearSettingsCache } from '@/lib/server/settings';
import { getFeatures } from '@/lib/server/features';
import { DEFAULT_OFFER_KEYS, DEFAULT_SERVICE_KEYS, presetPayload } from '@/config/presets';

export const dynamic = 'force-dynamic';

const TIME_RE = /^\d{2}:\d{2}(:\d{2})?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const nullableTime = (v: unknown) => (typeof v === 'string' && TIME_RE.test(v) ? v : null);
const nullableDate = (v: unknown) => (typeof v === 'string' && DATE_RE.test(v) ? v : null);
const dayList = (v: unknown) =>
  Array.isArray(v) && v.length ? v.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : null;
const idList = (v: unknown) => (Array.isArray(v) ? v.map((x) => str(x, 64)).filter(Boolean) : []);

/**
 * Push the barber's newest owner-made ledger entry (deduction, payout, savings, price edit…)
 * with amount, reason and resulting balance. Keyed by the ledger row id → never sent twice.
 * The hidden bonus pool never creates such rows, so it stays invisible.
 */
async function notifyLatestWallet(barberId: string, onlyType?: string) {
  let q = db().from('wallet_adjustments').select('id,type,amount,balance_after,reason').eq('barber_id', barberId).neq('type', 'commission');
  if (onlyType) q = q.eq('type', onlyType);
  const { data } = await q.order('created_at', { ascending: false }).limit(1);
  const row = data?.[0] as { id: string; type: string; amount: number; balance_after: number; reason: string | null } | undefined;
  if (!row) return;
  await notify({ barberId }, messages.wallet(row.type, Number(row.amount), Number(row.balance_after), row.reason), `wallet:${row.id}`);
}

/** Two barbers can't share one bank ID. */
function loginFree<T extends { error: { message: string } | null }>(r: T): T {
  if (r.error && /barbers_bank_login_key/.test(r.error.message)) throw new HttpError(409, 'BANK_LOGIN_TAKEN');
  return r;
}

async function bumpSession(barberId: string) {
  const row = must(await db().from('barbers').select('session_version').eq('id', barberId).single()) as { session_version: number };
  must(await db().from('barbers').update({ session_version: (row.session_version ?? 1) + 1 }).eq('id', barberId).select('id'));
}

export const POST = handler(async (req: Request) => {
  await requireAdmin();
  const body = await req.json().catch(() => ({}));
  const type = str(body.type, 40);
  const id = str(body.id, 64) || null;

  switch (type) {
    // ---------------- branches
    case 'upsert_branch': {
      const row = {
        name: str(body.name, 80),
        slug: str(body.slug, 40).toLowerCase(),
        address: str(body.address, 200) || null,
        location_url: str(body.location_url, 500) || null,
        phone: str(body.phone, 30) || null,
        open_time: nullableTime(body.open_time) ?? '09:00',
        close_time: nullableTime(body.close_time) ?? '21:00',
        default_slot_minutes: Math.round(numv(body.default_slot_minutes)) || alamiConfig.timing.serviceDefaultMinutes,
        next_day_booking_enabled: !!body.next_day_booking_enabled,
        is_active: body.is_active !== false,
      };
      if (!row.name || !/^[a-z0-9-]+$/.test(row.slug)) throw new HttpError(400, 'BAD_REQUEST');
      if (id) must(await db().from('branches').update(row).eq('id', id).select('id'));
      else {
        const created = must(await db().from('branches').insert(row).select('id').single()) as { id: string };
        // New salon starts with the standard services & offers → the owner only adjusts prices
        const p = presetPayload(DEFAULT_SERVICE_KEYS, DEFAULT_OFFER_KEYS);
        await addCatalog(created.id, p.services, p.offers).catch((e) => console.error('[alami] default catalog', e));
      }
      return ok({ ok: true });
    }
    case 'delete_branch': {
      must(await db().from('branches').update({ is_active: false }).eq('id', id!).select('id'));
      return ok({ ok: true });
    }

    // ---------------- barbers
    case 'upsert_barber': {
      const row = {
        branch_id: str(body.branch_id, 64),
        display_name: str(body.display_name, 60),
        chair_number: Math.max(1, Math.round(numv(body.chair_number)) || 1),
        commission_rate: Math.min(100, Math.max(0, numv(body.commission_rate))),
      };
      if (!row.branch_id || !row.display_name || !Number.isFinite(row.commission_rate)) throw new HttpError(400, 'BAD_REQUEST');
      // own working hours (migration 016): empty = the salon's hours / every day
      if ('work_start' in body || 'work_end' in body || 'work_days' in body) {
        const tm = (v: unknown) => (/^\d{2}:\d{2}/.test(str(v, 8)) ? str(v, 8).slice(0, 5) : null);
        const days = Array.isArray(body.work_days) ? [...new Set(body.work_days.map(Number).filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6))] : [];
        const hours = { work_start: tm(body.work_start), work_end: tm(body.work_end), work_days: days.length && days.length < 7 ? days : null };
        if (hours.work_start && hours.work_start === hours.work_end) throw new HttpError(400, 'BAD_REQUEST');
        const probe = await db().from('barbers').select('work_start').limit(1);
        if (!probe.error) Object.assign(row, hours);
        else if (hours.work_start || hours.work_end || hours.work_days) throw new HttpError(503, 'MIGRATION_016_REQUIRED');
      }
      // bank sign-in + how he is paid (migration 018)
      const bankPin = str(body.bank_pin, 40);
      if (bankPin && bankPin.length < 4) throw new HttpError(400, 'PIN_TOO_SHORT');
      const hasBank = !(await db().from('barbers').select('bank_login').limit(1)).error;
      if (hasBank) {
        if ('bank_login' in body) Object.assign(row, { bank_login: str(body.bank_login, 40) || null });
        if (['daily', 'weekly', 'monthly'].includes(body.payout_mode)) Object.assign(row, { payout_mode: body.payout_mode });
      } else if (bankPin || str(body.bank_login, 40) || (body.payout_mode && body.payout_mode !== 'daily')) throw new HttpError(503, 'MIGRATION_018_REQUIRED');
      const pin = str(body.pin, 20);
      let barberId = id;
      if (id) {
        must(loginFree(await db().from('barbers').update(row).eq('id', id).select('id')));
      } else {
        if (pin.length < 4) throw new HttpError(400, 'PIN_TOO_SHORT');
        const created = must(loginFree(await db().from('barbers').insert({ ...row, pin_hash: 'x' }).select('id').single())) as { id: string };
        barberId = created.id;
      }
      if (pin) {
        must(await db().rpc('set_barber_pin', { p_barber_id: barberId, p_pin: pin }));
        if (id) await bumpSession(id); // new PIN logs the barber out everywhere
      }
      if (bankPin) must(await db().rpc('set_bank_password', { p_barber: barberId, p_pass: bankPin }));
      // Hidden bonus set directly in the Add Barber form (same rule the wallet screen edits later)
      if (body.bonus && typeof body.bonus === 'object') {
        const min = Math.max(0, numv(body.bonus.min) || 0);
        const max = Math.max(min, numv(body.bonus.max) || 0);
        must(
          await db()
            .from('barber_bonus_rules')
            .upsert({ barber_id: barberId, min_amount: min, max_amount: max, is_active: !!body.bonus.active && max > 0, updated_at: new Date().toISOString() })
            .select('barber_id'),
        );
      }
      return ok({ ok: true, id: barberId });
    }
    case 'handover_resolve': {
      // "تسليم رصيد": the owner gave the cash to the barber, or sends the balance back to his bank
      const status = body.status === 'returned' ? 'returned' : 'paid';
      const r = await db().rpc('bank_handover_resolve', { p_id: id, p_status: status });
      const row = must(r) as { from_barber: string; amount: number };
      if (status === 'paid') await notify({ barberId: row.from_barber }, messages.handoverPaid(Number(row.amount)), `handover-paid:${id}`);
      else await notifyLatestWallet(row.from_barber, 'handover_return');
      return ok({ ok: true });
    }
    case 'delete_barber': {
      must(await db().from('barbers').update({ is_active: false }).eq('id', id!).select('id'));
      return ok({ ok: true });
    }
    case 'freeze_barber': {
      must(await db().from('barbers').update({ is_frozen: !!body.frozen }).eq('id', id!).select('id'));
      return ok({ ok: true });
    }
    case 'regenerate_qr': {
      must(await db().from('barbers').update({ barber_qr_code: randomBytes(12).toString('hex') }).eq('id', id!).select('id'));
      return ok({ ok: true });
    }
    case 'regenerate_login_qr': {
      // New quick-login QR; old QR + every logged-in device stop working.
      must(await db().from('barbers').update({ login_token: randomBytes(16).toString('hex') }).eq('id', id!).select('id'));
      await bumpSession(id!);
      return ok({ ok: true });
    }
    case 'logout_barber_everywhere': {
      await bumpSession(id!);
      return ok({ ok: true });
    }

    // ---------------- hidden bonus pool
    case 'set_bonus_rule': {
      const min = Math.max(0, numv(body.min) || 0);
      const max = Math.max(min, numv(body.max) || 0);
      must(
        await db()
          .from('barber_bonus_rules')
          .upsert({ barber_id: str(body.barberId, 64), min_amount: min, max_amount: max, is_active: !!body.active && max > 0, updated_at: new Date().toISOString() })
          .select('barber_id'),
      );
      return ok({ ok: true });
    }
    case 'add_bonus_today': {
      const min = numv(body.min);
      const max = numv(body.max);
      const amount = must(await db().rpc('add_bonus_pool', { p_barber_id: str(body.barberId, 64), p_date: today(), p_min: min, p_max: Math.max(min, max) }));
      return ok({ ok: true, amount });
    }
    case 'flush_bonus': {
      const amount = must(await db().rpc('flush_bonus_pool', { p_barber_id: str(body.barberId, 64), p_date: today() }));
      return ok({ ok: true, amount });
    }

    case 'clear_client_blocks': {
      // owner lifts today's anti-abuse blocks (devices + networks) and resets today's counters
      await db().from('client_blocks').delete().eq('day', today());
      await db().from('client_action_log').delete().eq('day', today());
      return ok({ ok: true });
    }

    case 'barber_return_now': {
      const d = today();
      const rows = must(await db().from('barber_days_off').select('*').eq('barber_id', id!).lte('start_date', d).gte('end_date', d)) as {
        id: string;
        start_date: string;
      }[];
      for (const r of rows) {
        if (r.start_date < d) await db().from('barber_days_off').update({ end_date: addDays(d, -1) }).eq('id', r.id);
        else await db().from('barber_days_off').delete().eq('id', r.id);
      }
      await db().from('barbers').update({ is_present_today: true, chair_status: 'available' }).eq('id', id!);
      return ok({ ok: true });
    }
    case 'upsert_day_off': {
      // owner sets / edits a barber's full day(s) off
      const s = nullableDate(body.start);
      const e = nullableDate(body.end) ?? s;
      const barberId = str(body.barberId, 64);
      if (!s || !e || e < s || !barberId) throw new HttpError(400, 'BAD_REQUEST');
      const row = { barber_id: barberId, start_date: s, end_date: e, reason: str(body.reason, 120) || null };
      if (id) must(await db().from('barber_days_off').update(row).eq('id', id).select('id'));
      else must(await db().from('barber_days_off').insert(row).select('id'));
      if (s <= today() && e >= today()) await db().from('barbers').update({ is_present_today: false, chair_status: 'closed' }).eq('id', barberId);
      return ok({ ok: true });
    }
    case 'approve_request': {
      const r = await approveRequest(str(body.ticketId, 64));
      return ok({ ok: true, ...r });
    }
    case 'reject_request': {
      await rejectRequest(str(body.ticketId, 64));
      return ok({ ok: true });
    }
    case 'delete_day_off': {
      await db().from('barber_days_off').delete().eq('id', id!);
      return ok({ ok: true });
    }

    // ---------------- services & offers
    case 'upsert_service': {
      const row = {
        branch_id: str(body.branch_id, 64),
        name_darja: str(body.name_darja, 60),
        name_ar: str(body.name_ar, 60) || str(body.name_darja, 60),
        emoji: str(body.emoji, 30) || 'scissors',
        duration_minutes: Math.max(1, Math.round(numv(body.duration_minutes)) || alamiConfig.timing.serviceDefaultMinutes),
        price: Math.max(0, numv(body.price) || 0),
        sort_order: Math.round(numv(body.sort_order)) || 0,
        is_active: body.is_active !== false,
      };
      if (!row.branch_id || !row.name_darja) throw new HttpError(400, 'BAD_REQUEST');
      // pre-chosen for customers (migration 014) – saved only when the column exists
      const full = { ...row, is_preselected: !!body.is_preselected };
      const save = (r: Record<string, unknown>) => (id ? db().from('service_bubbles').update(r).eq('id', id).select('id') : db().from('service_bubbles').insert(r).select('id'));
      let res = await save(full);
      if (res.error && /is_preselected/.test(res.error.message)) res = await save(row);
      must(res);
      return ok({ ok: true });
    }
    case 'delete_service': {
      // really removed: first taken out of every offer that included it, then deleted
      const offs = must(await db().from('special_offers').select('id,included_service_ids').contains('included_service_ids', [id!])) as {
        id: string;
        included_service_ids: string[];
      }[];
      for (const o of offs) await db().from('special_offers').update({ included_service_ids: o.included_service_ids.filter((x) => x !== id) }).eq('id', o.id);
      const del = await db().from('service_bubbles').delete().eq('id', id!).select('id');
      if (del.error) must(await db().from('service_bubbles').update({ is_active: false }).eq('id', id!).select('id')); // fallback: hide it
      return ok({ ok: true });
    }
    case 'settle_credit': {
      // owner marks any barber's credit ("نوار") as paid → the barber's share is added now
      const paid = await settleCredit(str(body.txId, 64), 'owner');
      return ok({ ok: true, paid });
    }
    case 'resolve_complaint': {
      const r = await db().from('complaints').update({ status: 'resolved', resolved_at: new Date().toISOString() }).eq('id', id!).select('id');
      if (r.error) throw new HttpError(503, 'MIGRATION_015_REQUIRED');
      return ok({ ok: true });
    }
    case 'clear_feedback': {
      // Exactly the items the owner's phone already saved. Complaints: the rows go. Reviews live on
      // the ticket: their text goes, and coins_awarded stays set so the customer can't review (and
      // collect points) twice. Reviews waiting for a points decision (paid_mismatch) are kept.
      const list = (v: unknown) => (Array.isArray(v) ? v.map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 500) : []);
      const parts = (v: string[]) => Array.from({ length: Math.ceil(v.length / 100) }, (_, i) => v.slice(i * 100, i * 100 + 100));
      const pointsOn = (await getFeatures()).points;
      for (const ids of parts(list(body.complaints))) must(await db().from('complaints').delete().in('id', ids).select('id'));
      for (const ids of parts(list(body.reviews))) {
        if (!pointsOn) must(await db().from('queue_tickets').update({ paid_mismatch: false }).in('id', ids).eq('paid_mismatch', true).select('id'));
        const notWaiting = 'paid_mismatch.is.null,paid_mismatch.eq.false';
        must(await db().from('queue_tickets').update({ coins_awarded: 0 }).in('id', ids).is('coins_awarded', null).or(notWaiting).select('id'));
        must(await db().from('queue_tickets').update({ rating: null, feedback: null, paid_claim: null }).in('id', ids).or(notWaiting).select('id'));
      }
      return ok({ ok: true });
    }
    case 'product_move': {
      const kind = body.kind === 'purchase' ? 'purchase' : 'sale';
      const amount = Math.round(numv(body.amount) * 100) / 100;
      const row = { branch_id: str(body.branchId, 64), barber_id: null, kind, product_name: str(body.name, 80), amount, note: str(body.note, 200) || null, created_by: 'owner' };
      if (!row.branch_id || !row.product_name || !(amount > 0)) throw new HttpError(400, 'BAD_REQUEST');
      const r = await db().from('product_moves').insert(row).select('id');
      if (r.error && /product_moves/.test(r.error.message)) throw new HttpError(503, 'MIGRATION_013_REQUIRED');
      must(r);
      return ok({ ok: true });
    }
    case 'delete_product_move': {
      // kept in the list struck through, out of the balance (migration 014); older DBs: removed
      const r = await db().from('product_moves').update({ deleted_at: new Date().toISOString() }).eq('id', id!).select('id');
      if (r.error && /deleted_at/.test(r.error.message)) must(await db().from('product_moves').delete().eq('id', id!).select('id'));
      else must(r);
      return ok({ ok: true });
    }
    case 'upsert_offer': {
      const row = {
        branch_id: str(body.branch_id, 64),
        title_darja: str(body.title_darja, 80),
        title_ar: str(body.title_ar, 80) || str(body.title_darja, 80),
        description_darja: str(body.description_darja, 300) || null,
        description_ar: str(body.description_ar, 300) || null,
        days_of_week: dayList(body.days_of_week),
        start_time: nullableTime(body.start_time),
        end_time: nullableTime(body.end_time),
        price: Math.max(0, numv(body.price) || 0),
        duration_minutes: Math.max(1, Math.round(numv(body.duration_minutes)) || alamiConfig.timing.serviceMaxMinutes),
        included_service_ids: idList(body.included_service_ids),
        valid_from: nullableDate(body.valid_from),
        valid_to: nullableDate(body.valid_to),
        is_active: body.is_active !== false,
        show_to_clients: body.show_to_clients !== false,
      };
      if (!row.branch_id || !row.title_darja) throw new HttpError(400, 'BAD_REQUEST');
      if (id) must(await db().from('special_offers').update(row).eq('id', id).select('id'));
      else must(await db().from('special_offers').insert(row).select('id'));
      return ok({ ok: true });
    }
    case 'bulk_catalog': {
      // presets ("الجاهز") or a copy from another salon; existing names are skipped
      const branchId = str(body.branch_id, 64);
      if (!branchId) throw new HttpError(400, 'BAD_REQUEST');
      const services = Array.isArray(body.services) ? body.services : [];
      const offers = Array.isArray(body.offers) ? body.offers : [];
      const added = await addCatalog(branchId, services, offers);
      return ok({ ok: true, ...added });
    }
    // ---------------- games (الألعاب)
    case 'upsert_game': {
      const kinds = ['wheel', 'raffle', 'scratch', 'quiz', 'giftbox'];
      const rewards = ['service', 'item', 'percent', 'coins'];
      const iso = (v: unknown) => (typeof v === 'string' && v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
      const questions = Array.isArray(body.questions)
        ? body.questions
            .slice(0, 10)
            .map((q: { q?: unknown; options?: unknown; answer?: unknown }) => {
              const options = Array.isArray(q?.options) ? q.options.slice(0, 6).map((o: unknown) => str(o, 80)).filter(Boolean) : [];
              // one or several correct options
              const ans = (Array.isArray(q?.answer) ? q.answer : [q?.answer]).map((x: unknown) => Math.round(numv(x))).filter((x: number) => x >= 0 && x < options.length);
              return { q: str(q?.q, 200), options, answer: [...new Set(ans)] };
            })
            .filter((q: { q: string; options: string[]; answer: number[] }) => q.q && q.options.length >= 2 && q.answer.length > 0)
        : [];
      // outcomes: wheel segments / gift boxes / scratch prizes ('none' = try again / empty)
      const prizes = Array.isArray(body.prizes)
        ? body.prizes.slice(0, 12).map((p: { label?: unknown; type?: unknown; value?: unknown }) => ({
            label: str(p?.label, 60),
            type: [...rewards, 'none'].includes(p?.type as string) ? (p.type as string) : 'none',
            value: Math.max(0, numv(p?.value) || 0),
          }))
        : [];
      const kind = kinds.includes(body.kind) ? body.kind : 'wheel';
      if (kind === 'wheel' && prizes.length < 3) throw new HttpError(400, 'WHEEL_NEEDS_3');
      if (kind === 'wheel' && !prizes.some((p: { type: string }) => p.type === 'none')) throw new HttpError(400, 'WHEEL_NEEDS_BLANK');
      if (kind === 'giftbox' && prizes.length < 2) throw new HttpError(400, 'BOXES_NEED_2');
      if (kind === 'raffle' && !iso(body.ends_at)) throw new HttpError(400, 'RAFFLE_NEEDS_END');
      if (['wheel', 'giftbox', 'scratch'].includes(kind) && prizes.length && !prizes.some((p: { type: string }) => p.type !== 'none'))
        throw new HttpError(400, 'NEEDS_A_PRIZE');
      const row = {
        branch_id: str(body.branch_id, 64) || null,
        kind,
        title: str(body.title, 80),
        description: str(body.description, 300) || null,
        is_active: body.is_active !== false,
        starts_at: iso(body.starts_at),
        ends_at: iso(body.ends_at),
        show_countdown: body.show_countdown !== false,
        eligible_service_ids: idList(body.eligible_service_ids),
        max_winners: Math.max(0, Math.round(numv(body.max_winners)) || 0),
        win_chance: Math.min(100, Math.max(0, numv(body.win_chance) || 0)),
        require_phone: body.require_phone !== false,
        reward_type: rewards.includes(body.reward_type) ? body.reward_type : 'percent',
        reward_value: Math.max(0, numv(body.reward_value) || 0),
        reward_label: str(body.reward_label, 80) || null,
        questions,
        ...(['wheel', 'giftbox', 'scratch'].includes(kind) ? { prizes } : {}),
      };
      if (!row.title) throw new HttpError(400, 'BAD_REQUEST');
      if (row.kind === 'quiz' && !questions.length) throw new HttpError(400, 'QUIZ_NEEDS_QUESTIONS');
      const r = id ? await db().from('games').update(row).eq('id', id).select('id') : await db().from('games').insert(row).select('id');
      if (r.error && /prizes/.test(r.error.message)) throw new HttpError(503, 'MIGRATION_010_REQUIRED');
      if (r.error && /games/.test(r.error.message)) throw new HttpError(503, 'MIGRATION_009_REQUIRED');
      must(r);
      return ok({ ok: true });
    }
    case 'delete_game': {
      must(await db().from('games').delete().eq('id', id!).select('id'));
      return ok({ ok: true });
    }

    // ---------------- points store (متجر النقاط)
    case 'upsert_product': {
      const row = {
        branch_id: str(body.branch_id, 64) || null,
        name: str(body.name, 80),
        description: str(body.description, 300) || null,
        price_dh: Math.max(0, numv(body.price_dh) || 0),
        points_price: Math.max(1, Math.round(numv(body.points_price)) || 0),
        is_active: body.is_active !== false,
        sort_order: Math.round(numv(body.sort_order)) || 0,
      };
      if (!row.name || !(row.points_price > 0)) throw new HttpError(400, 'BAD_REQUEST');
      const r = id ? await db().from('store_products').update(row).eq('id', id).select('id') : await db().from('store_products').insert(row).select('id');
      if (r.error && /store_products/.test(r.error.message)) throw new HttpError(503, 'MIGRATION_009_REQUIRED');
      must(r);
      return ok({ ok: true });
    }
    case 'delete_product': {
      must(await db().from('store_products').delete().eq('id', id!).select('id'));
      return ok({ ok: true });
    }
    case 'redemption_status': {
      // handed over → same confirmation as a QR scan (books the loyalty expense)
      if (body.status !== 'cancelled') {
        const r = await confirmRedemption({ id: id! }, { kind: 'owner' }, str(body.branchId, 64) || null);
        return ok({ ok: true, amount: r.amount });
      }
      // cancelled → coins go back to the customer
      const status = 'cancelled';
      const r = must(
        await db().from('store_redemptions').update({ status, done_at: new Date().toISOString() }).eq('id', id!).eq('status', 'pending').select('*').maybeSingle(),
      ) as { id: string; customer_id: string; points_used: number } | null;
      if (!r) throw new HttpError(404, 'NOT_FOUND');
      if (status === 'cancelled') await applyCoins(r.customer_id, r.points_used, 'refund', null, r.id);
      return ok({ ok: true });
    }
    case 'adjust_coins': {
      // owner tops up / corrects a customer's coins by phone number
      const c = await ensureCustomer(str(body.phone, 20), str(body.name, 60) || undefined);
      if (!c) throw new HttpError(400, 'BAD_PHONE');
      const balance = await applyCoins(c.id, Math.round(numv(body.delta) || 0), 'admin', null, null);
      return ok({ ok: true, balance });
    }
    case 'resolve_mismatch': {
      // paid-amount conflict checked by the owner: award the coins anyway, or just close it
      const t = must(await db().from('queue_tickets').select('id,customer_id,paid_claim').eq('id', id!).maybeSingle()) as {
        id: string;
        customer_id: string | null;
        paid_claim: number | null;
      } | null;
      if (!t) throw new HttpError(404, 'NOT_FOUND');
      let coins = 0;
      if (body.award && t.customer_id) {
        const tx = must(await db().from('transactions').select('final_price').eq('ticket_id', t.id).maybeSingle()) as { final_price: number } | null;
        coins = serviceCoins(Number(tx?.final_price ?? 0));
        await applyCoins(t.customer_id, coins, 'service', t.id, null);
      }
      must(await db().from('queue_tickets').update({ paid_mismatch: false, coins_awarded: coins }).eq('id', t.id).select('id'));
      return ok({ ok: true, coins });
    }

    case 'delete_offer': {
      must(await db().from('special_offers').delete().eq('id', id!).select('id'));
      return ok({ ok: true });
    }

    // ---------------- money: the Bank holds the balance; the owner only confirms hand-overs.
    case 'release_savings': {
      // money set aside with the old controls goes back, in full, to the barber's balance
      const b = must(await db().from('barbers').select('saved_rollover_balance').eq('id', id!).maybeSingle()) as { saved_rollover_balance: number } | null;
      const amount = Number(b?.saved_rollover_balance ?? 0);
      if (!(amount > 0)) throw new HttpError(400, 'NOTHING_TO_PAY');
      must(await db().rpc('apply_wallet_adjustment', { p_barber_id: id, p_type: 'rollover_release', p_amount: amount, p_reason: null, p_note: null, p_by: 'owner' }));
      await notifyLatestWallet(id!);
      return ok({ ok: true });
    }
    case 'edit_price': {
      must(
        await db().rpc('edit_transaction_price', {
          p_tx_id: str(body.txId, 64),
          p_new_price: numv(body.newPrice),
          p_new_baksheesh: body.newBaksheesh === undefined || body.newBaksheesh === '' ? null : numv(body.newBaksheesh),
          p_reason: str(body.reason, 300) || null,
          p_editor: 'owner',
          p_tip_to_wallet: alamiConfig.money.baksheeshToWallet,
        }),
      );
      const tx = must(await db().from('transactions').select('barber_id').eq('id', str(body.txId, 64)).maybeSingle()) as { barber_id: string } | null;
      if (tx) await notifyLatestWallet(tx.barber_id, 'price_edit');
      return ok({ ok: true });
    }

    // ---------------- expenses
    case 'set_setting': {
      const key = str(body.key, 40);
      if (!['merge_expenses', 'merge_services', 'feedback_seen_at', 'points_enabled', 'attendance_enabled', 'auto_progress'].includes(key)) throw new HttpError(400, 'BAD_REQUEST');
      const r = await db().from('app_settings').upsert({ key, value: body.value ?? null, updated_at: new Date().toISOString() }).select('key');
      if (r.error && /app_settings/.test(r.error.message)) throw new HttpError(503, 'MIGRATION_014_REQUIRED');
      must(r);
      clearSettingsCache();
      return ok({ ok: true });
    }

    case 'add_expense': {
      // "all salons" (merged expenses): stored once, flagged shared, on the first salon
      if (body.branch_id === 'all') {
        const first = must(await db().from('branches').select('id').eq('is_active', true).order('created_at').limit(1)) as { id: string }[];
        if (!first.length) throw new HttpError(400, 'BAD_REQUEST');
        body.branch_id = first[0].id;
        body.__shared = true;
      }
      const amount = numv(body.amount);
      const row = {
        branch_id: str(body.branch_id, 64),
        barber_id: str(body.barber_id, 64) || null,
        description: str(body.description, 120),
        category: (alamiConfig.expenses.categories as readonly string[]).includes(body.category) ? body.category : 'other',
        amount,
        paid_by: ['shop_cash', 'barber_pocket', 'owner'].includes(body.paid_by) ? body.paid_by : 'owner',
        expense_date: nullableDate(body.expense_date) ?? today(),
      };
      if (!row.branch_id || !row.description || !(amount > 0)) throw new HttpError(400, 'BAD_REQUEST');
      if (body.__shared) {
        const r = await db().from('shop_expenses').insert({ ...row, created_by: 'owner', is_shared: true }).select('id');
        if (r.error && /is_shared/.test(r.error.message)) throw new HttpError(503, 'MIGRATION_014_REQUIRED');
        must(r);
        return ok({ ok: true });
      }
      const ins = await db().from('shop_expenses').insert({ ...row, created_by: 'owner' }).select('id');
      if (ins.error && /created_by/.test(ins.error.message)) must(await db().from('shop_expenses').insert(row).select('id')); // migration 007 not run yet
      else must(ins);
      return ok({ ok: true });
    }
    case 'reimburse_expense': {
      const e = must(await db().from('shop_expenses').select('*').eq('id', id!).maybeSingle()) as {
        id: string;
        barber_id: string | null;
        amount: number;
        paid_by: string;
        reimbursed: boolean;
        description: string;
        deleted_at?: string | null;
      } | null;
      if (!e || e.deleted_at) throw new HttpError(404, 'NOT_FOUND');
      if (e.reimbursed) return ok({ ok: true });
      // Barber paid from pocket → optionally credit wallet instead of cash.
      if (body.toWallet && e.barber_id) {
        must(
          await db().rpc('apply_wallet_adjustment', {
            p_barber_id: e.barber_id,
            p_type: 'reimbursement',
            p_amount: e.amount,
            p_reason: e.description,
            p_note: 'shop_expense',
            p_by: 'owner',
          }),
        );
        await notifyLatestWallet(e.barber_id, 'reimbursement');
      }
      must(await db().from('shop_expenses').update({ reimbursed: true, reimbursed_at: new Date().toISOString() }).eq('id', e.id).select('id'));
      return ok({ ok: true });
    }
    case 'delete_expense': {
      // Soft delete: the row stays in the logs (faded) but never counts in any total.
      const r = await db().from('shop_expenses').update({ deleted_at: new Date().toISOString() }).eq('id', id!).select('id');
      if (r.error && /deleted_at/.test(r.error.message)) throw new HttpError(503, 'MIGRATION_007_REQUIRED');
      must(r);
      return ok({ ok: true });
    }

    // ---------------- monthly reset (after Excel download)
    case 'archive_month': {
      const year = Math.round(numv(body.year));
      const month = Math.round(numv(body.month));
      if (!(year > 2000 && month >= 1 && month <= 12)) throw new HttpError(400, 'BAD_REQUEST');
      const branchIds: string[] = body.branchId
        ? [str(body.branchId, 64)]
        : (must(await db().from('branches').select('id')) as { id: string }[]).map((b) => b.id);
      const results = [];
      for (const b of branchIds) {
        results.push(must(await db().rpc('archive_and_reset_month', { p_branch_id: b, p_year: year, p_month: month })));
      }
      return ok({ ok: true, results });
    }
  }
  throw new HttpError(400, 'UNKNOWN_ACTION');
});
