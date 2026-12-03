import { handler, ok, requireAdmin } from '@/lib/server/http';
import { db, must } from '@/lib/server/supabase';
import { loadBarberDays, today, toPublicDay } from '@/lib/server/data';
import type { Barber, Branch } from '@/lib/types';

export const dynamic = 'force-dynamic';

/** Everything the owner dashboard manages (catalog, staff, logs, archives, live status). */
export const GET = handler(async () => {
  await requireAdmin();
  const [branches, barbers, services, offers, logs, expenses, archives, daysOff, reqs, games, products, mismatches, redemptions, credits, moves] = await Promise.all([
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
  ]);
  const opt = <T,>(r: { data: T[] | null; error: unknown }) => (r.error ? [] : (r.data ?? []));
  const br = must(branches) as Branch[];
  const bb = (must(barbers) as (Barber & { pin_hash?: string })[]).map(({ pin_hash: _p, ...b }) => (void _p, b as Barber));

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
    productMoves: moves.error ? null : opt(moves),
    live,
  });
});
