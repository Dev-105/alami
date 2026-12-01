import { randomBytes } from 'crypto';
import { handler, HttpError, numv, ok, requireAdmin, str } from '@/lib/server/http';
import { db, must } from '@/lib/server/supabase';
import { today } from '@/lib/server/data';
import { addDays } from '@/lib/time';
import { alamiConfig } from '@/config/alami.config';
import { messages, notify } from '@/lib/server/push';
import { addCatalog } from '@/lib/server/catalog';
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
      const pin = str(body.pin, 20);
      let barberId = id;
      if (id) {
        must(await db().from('barbers').update(row).eq('id', id).select('id'));
      } else {
        if (pin.length < 4) throw new HttpError(400, 'PIN_TOO_SHORT');
        const created = must(await db().from('barbers').insert({ ...row, pin_hash: 'x' }).select('id').single()) as { id: string };
        barberId = created.id;
      }
      if (pin) {
        must(await db().rpc('set_barber_pin', { p_barber_id: barberId, p_pin: pin }));
        if (id) await bumpSession(id); // new PIN logs the barber out everywhere
      }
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
      if (id) must(await db().from('service_bubbles').update(row).eq('id', id).select('id'));
      else must(await db().from('service_bubbles').insert(row).select('id'));
      return ok({ ok: true });
    }
    case 'delete_service': {
      must(await db().from('service_bubbles').update({ is_active: false }).eq('id', id!).select('id'));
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
    case 'delete_offer': {
      must(await db().from('special_offers').delete().eq('id', id!).select('id'));
      return ok({ ok: true });
    }

    // ---------------- wallet (owner QR quick actions)
    case 'wallet_adjust': {
      const wtype = str(body.walletType, 30);
      if (!['full_payout', 'partial_payout', 'deduction', 'rollover_save', 'rollover_release', 'bonus'].includes(wtype))
        throw new HttpError(400, 'INVALID_TYPE');
      const balance = must(
        await db().rpc('apply_wallet_adjustment', {
          p_barber_id: str(body.barberId, 64),
          p_type: wtype,
          p_amount: wtype === 'full_payout' ? 0 : numv(body.amount),
          p_reason: str(body.reason, 300) || null,
          p_note: str(body.note, 300) || null,
          p_by: 'owner',
        }),
      );
      await notifyLatestWallet(str(body.barberId, 64)); // barber sees amount + reason (البزطام transparency)
      return ok({ ok: true, balance });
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
    case 'add_expense': {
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
