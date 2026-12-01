import { handler, HttpError, ok, requireAdmin, str } from '@/lib/server/http';
import { db } from '@/lib/server/supabase';
import { today } from '@/lib/server/data';
import { addDays } from '@/lib/time';

export const dynamic = 'force-dynamic';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOOKBACK_DAYS = 45;

/**
 * Backlog of finished days whose daily Excel report was never downloaded.
 * A day is pending when it had activity (services, expenses or queue tickets) and has no
 * 'all branches' export, nor an export for every branch that had activity that day.
 */
export const GET = handler(async () => {
  await requireAdmin();
  const to = addDays(today(), -1); // today is not finished yet
  const from = addDays(today(), -LOOKBACK_DAYS);

  const [tx, ex, tk, done] = await Promise.all([
    db().from('transactions').select('business_date,branch_id,final_price').gte('business_date', from).lte('business_date', to).limit(20000),
    db().from('shop_expenses').select('*').gte('expense_date', from).lte('expense_date', to).limit(5000),
    db().from('queue_tickets').select('service_date,branch_id').gte('service_date', from).lte('service_date', to).limit(20000),
    db().from('daily_exports').select('day,branch_key').gte('day', from).lte('day', to),
  ]);
  if (done.error) return ok({ available: false, pending: [] }); // migration 006 not run

  const days = new Map<string, { branches: Set<string>; services: number; revenue: number }>();
  const touch = (day: string, branch: string) => {
    const d = days.get(day) ?? { branches: new Set<string>(), services: 0, revenue: 0 };
    d.branches.add(branch);
    days.set(day, d);
    return d;
  };
  for (const r of (tx.data ?? []) as { business_date: string; branch_id: string; final_price: number }[]) {
    const d = touch(r.business_date, r.branch_id);
    d.services++;
    d.revenue += Number(r.final_price);
  }
  for (const r of (ex.data ?? []) as { expense_date: string; branch_id: string; deleted_at?: string | null }[]) if (!r.deleted_at) touch(r.expense_date, r.branch_id);
  for (const r of (tk.data ?? []) as { service_date: string; branch_id: string }[]) touch(r.service_date, r.branch_id);

  const exported = new Map<string, Set<string>>();
  for (const r of (done.data ?? []) as { day: string; branch_key: string }[]) {
    (exported.get(r.day) ?? exported.set(r.day, new Set()).get(r.day)!).add(r.branch_key);
  }

  const pending = [...days.entries()]
    .filter(([day, info]) => {
      const keys = exported.get(day);
      if (!keys) return true;
      if (keys.has('all')) return false;
      return ![...info.branches].every((b) => keys.has(b));
    })
    .map(([day, info]) => ({ date: day, services: info.services, revenue: Math.round(info.revenue * 100) / 100 }))
    .sort((a, b) => b.date.localeCompare(a.date));

  return ok({ available: true, pending });
});

/** Mark one or more days as downloaded (scope: all branches or one branch). */
export const POST = handler(async (req: Request) => {
  await requireAdmin();
  const body = await req.json().catch(() => ({}));
  const dates: string[] = (Array.isArray(body.dates) ? body.dates : [body.date]).map((d: unknown) => str(d, 10)).filter((d: string) => DATE_RE.test(d)).slice(0, 62);
  if (!dates.length) throw new HttpError(400, 'BAD_REQUEST');
  const branchKey = str(body.branchId, 64) || 'all';
  const fileName = str(body.fileName, 120) || null;

  // upsert; bump the counter if it already existed
  const { data: existing } = await db().from('daily_exports').select('day,times').in('day', dates).eq('branch_key', branchKey);
  const times = new Map(((existing ?? []) as { day: string; times: number }[]).map((r) => [r.day, r.times]));
  const rows = dates.map((day) => ({ day, branch_key: branchKey, file_name: fileName, exported_at: new Date().toISOString(), times: (times.get(day) ?? 0) + 1 }));
  const res = await db().from('daily_exports').upsert(rows, { onConflict: 'day,branch_key' });
  return ok({ ok: !res.error, tracked: !res.error });
});
