import { handler, ok, requireAdmin } from '@/lib/server/http';
import { db, must } from '@/lib/server/supabase';
import { loadBarberDays, today, toPublicDay } from '@/lib/server/data';
import type { Barber, Branch } from '@/lib/types';

export const dynamic = 'force-dynamic';

/** Everything the owner dashboard manages (catalog, staff, logs, archives, live status). */
export const GET = handler(async () => {
  await requireAdmin();
  const [branches, barbers, services, offers, logs, expenses, archives, daysOff] = await Promise.all([
    db().from('branches').select('*').order('created_at'),
    db().from('barbers').select('*').eq('is_active', true).order('chair_number'), // pin_hash stripped below
    db().from('service_bubbles').select('*').order('sort_order'),
    db().from('special_offers').select('*').order('created_at'),
    db().from('transaction_price_logs').select('*').order('created_at', { ascending: false }).limit(200),
    db().from('shop_expenses').select('*').order('expense_date', { ascending: false }).order('created_at', { ascending: false }).limit(300),
    db().from('monthly_archive_summaries').select('*').order('year', { ascending: false }).order('month', { ascending: false }),
    db().from('barber_days_off').select('*').gte('end_date', today()).order('start_date'),
  ]);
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
    live,
  });
});
