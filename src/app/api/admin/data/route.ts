import { handler, ok, requireAdmin } from '@/lib/server/http';
import { after } from 'next/server';
import { sweep } from '@/lib/server/autoflow';
import { db, must } from '@/lib/server/supabase';
import { loadBarberDays, today, toPublicDay } from '@/lib/server/data';
import type { Barber, Branch } from '@/lib/types';

export const dynamic = 'force-dynamic';

/** Everything the owner dashboard manages (catalog, staff, logs, archives, live status). */
export const GET = handler(async () => {
  await requireAdmin();
  after(() => sweep());
  const [branches, barbers, services, offers, logs, expenses, archives, daysOff, reqs, games, products, mismatches, redemptions, credits, moves, bonusRules, bonusPools, settings, complaints, reviews, handovers, attendance] = await Promise.all([
    db().from('branches').select('*').order('created_at'),
    db().from('barbers').select('*').eq('is_active', true).order('chair_number'), // pin_hash stripped below
    db().from('service_bubbles').select('*').order('sort_order'),
    db().from('special_offers').select('*').order('created_at'),
    db().from('transaction_price_logs').select('*').order('created_at', { ascending: false }).limit(200),
    db().from('shop_expenses').select('*').order('expense_date', { ascending: false }).order('created_at', { ascending: false }).limit(300),
    db().from('monthly_archive_summaries').select('*').order('year', { ascending: false }).order('month', { ascending: false }),
    db().from('barber_days_off').select('*').gte('end_date', today()).order('start_date'),
    // migration 009 (optional: empty lists until it is run)
    db().from('queue_tickets').select('*').eq('status', 'requested').gte('service_date', today()).order('created_at'),
    db().from('games').select('*').order('created_at', { ascending: false }),
    db().from('store_products').select('*').order('sort_order'),
    db().from('queue_tickets').select('id,ticket_code,client_name,client_phone,barber_id,branch_id,service_date,paid_claim,expected_price,rating,feedback,customer_id').eq('paid_mismatch', true).order('created_at', { ascending: false }).limit(50),
    db().from('store_redemptions').select('*, customer:customers(phone,name,coins), product:store_products(name,price_dh,points_price)').eq('status', 'pending').order('created_at', { ascending: false }).limit(100),
    // migration 013: open credits ("نوار") of every barber + products wallets
    db().from('transactions').select('id,barber_id,branch_id,client_name,credit_phone,final_price,description,business_date,created_at').eq('is_credit', true).is('credit_settled_at', null).order('created_at', { ascending: false }).limit(500),
    db().from('product_moves').select('*').order('created_at', { ascending: false }).limit(2000),
    // rewards (hidden bonus) for the barbers panel + owner settings (migration 014)
    db().from('barber_bonus_rules').select('*'),
    db().from('barber_bonus_pools').select('barber_id,total_amount,distributed_amount').eq('pool_date', today()),
    db().from('app_settings').select('key,value'),
    // customer complaints (migration 015)
    db().from('complaints').select('*, ticket:queue_tickets(client_phone,queue_number,ticket_code,service_date)').order('created_at', { ascending: false }).limit(300),
    // reviews (المراجعات): rating + comment + what the customer said he paid
    db().from('queue_tickets').select('id,barber_id,branch_id,client_name,client_phone,rating,feedback,paid_claim,paid_mismatch,service_date,finished_at').not('rating', 'is', null).order('finished_at', { ascending: false, nullsFirst: false }).limit(200),
    // balances to hand over in cash + today's arrivals (migration 016)
    db().from('bank_transfers').select('id,from_barber,amount,created_at').eq('status', 'due').order('created_at'),
    db().from('attendance').select('barber_id,check_in_at,minutes,kind,amount,refunded_at').eq('work_date', today()),
  ]);
  const opt = <T,>(r: { data: T[] | null; error: unknown }) => (r.error ? [] : (r.data ?? []));
  // recorded price of each reviewed turn (to compare with what the customer said)
  const revRows = opt(reviews) as { id: string }[];
  const recorded = revRows.length
    ? (opt(await db().from('transactions').select('ticket_id,final_price').in('ticket_id', revRows.map((r) => r.id))) as { ticket_id: string; final_price: number }[])
    : [];
  const priceOf = Object.fromEntries(recorded.map((x) => [x.ticket_id, Number(x.final_price)]));
  const br = must(branches) as Branch[];
  const bb = (must(barbers) as (Barber & { pin_hash?: string; bank_pin_hash?: string })[]).map(({ pin_hash: _p, bank_pin_hash: _b, ...b }) => (void _p, void _b, { ...b, has_bank_password: !!_b } as Barber));

  // Live status per branch
  const live: Record<string, ReturnType<typeof toPublicDay>[]> = {};
  for (const b of br.filter((x) => x.is_active)) {
    const days = await loadBarberDays(b, bb.filter((x) => x.branch_id === b.id), today());
    live[b.id] = days.map(toPublicDay);
  }

  return ok({
    today: today(),
    branches: br,
    barbers: bb,
    services: must(services),
    offers: must(offers),
    priceLogs: must(logs),
    expenses: must(expenses),
    archives: must(archives),
    daysOff: must(daysOff),
    requests: opt(reqs),
    games: opt(games),
    products: opt(products),
    paidMismatches: opt(mismatches),
    redemptions: opt(redemptions),
    loyaltyReady: !games.error,
    credits: opt(credits),
    bonusRules: opt(bonusRules),
    bonusPools: opt(bonusPools),
    settings: Object.fromEntries(opt(settings as { data: { key: string; value: unknown }[] | null; error: unknown }).map((s) => [s.key, s.value])),
    productMoves: moves.error ? null : opt(moves),
    complaints: complaints.error ? null : opt(complaints),
    reviews: (revRows as Record<string, unknown>[]).map((r) => ({ ...r, recorded: priceOf[r.id as string] ?? null })),
    handovers: opt(handovers),
    attendance: opt(attendance),
    live,
  });
});
