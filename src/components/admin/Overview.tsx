'use client';
import Link from 'next/link';
import { rememberReturn } from '@/lib/walletNav';
import { useEffect, useMemo, useState } from 'react';
import { usePrefs } from '@/components/Providers';
import { Badge, Card, Fold, Select, Spinner, Tabs } from '@/components/ui';
import { useLiveData } from '@/lib/hooks';
import { alamiConfig } from '@/config/alami.config';
import { fmtTime, minToTime, monthStart, timeToMin, weekStart } from '@/lib/time';
import { cx, money } from '@/lib/format';
import { addTotals, archiveTotals, groupBy, totals, type Totals } from '@/lib/stats';
import { nameMaps, type AdminData, type ReportData } from './shared';
import { Ico, Icon3D } from '../Icon';
import { unseenFeedback } from './Feedback';
import { BarChart, HBarList, StackBar } from '../charts';
import { LiveStatusBadge } from '../LiveStatus';

type Period = 'daily' | 'weekly' | 'monthly' | 'yearly';
const VIEW_KEY = 'alami-owner-overview-view';
export const OWNER_REFRESH_EVENT = 'alami-owner-refresh';

export function rangeFor(period: Period, today: string): { from: string; to: string } {
  if (period === 'daily') return { from: today, to: today };
  if (period === 'weekly') return { from: weekStart(today), to: today };
  if (period === 'monthly') return { from: monthStart(today), to: today };
  return { from: `${today.slice(0, 4)}-01-01`, to: today };
}

export function Overview({ data, go }: { data: AdminData; go: (x: 'barbers' | 'expenses' | 'feedback' | 'catalog') => void }) {
  const { t } = usePrefs();
  const [period, setPeriod] = useState<Period>('daily');
  const [branchId, setBranchId] = useState('');
  const names = nameMaps(data);
  const qrById = Object.fromEntries(data.barbers.map((b) => [b.id, b.barber_qr_code]));
  const { from, to } = rangeFor(period, data.today);

  // Remember the chosen period / branch so a reload shows the same cached view.
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(VIEW_KEY) || '{}');
      if (['daily', 'weekly', 'monthly', 'yearly'].includes(s.period)) setPeriod(s.period);
      if (typeof s.branchId === 'string') setBranchId(s.branchId);
    } catch {}
  }, []);
  useEffect(() => {
    localStorage.setItem(VIEW_KEY, JSON.stringify({ period, branchId }));
  }, [period, branchId]);

  // Stats: cached per (period, branch). Within the 20 s lock a visit/reload shows the
  // cache and makes no request; no background polling, no "updating" indicator.
  // merged expenses («دمج المصاريف»): every barber of every salon is ONE project – all revenue
  // together, all expenses deducted from it, one net profit. No per-salon split while merged.
  const merged = data.settings?.merge_expenses === true;
  const qBranch = merged ? '' : branchId;
  const bId = qBranch;
  const live = useLiveData<ReportData>(`/api/admin/report?from=${from}&to=${to}${qBranch ? `&branchId=${qBranch}` : ''}`, {
    snapshotKey: `admin-report:${from}:${to}:${qBranch || 'all'}`,
  });
  const report = live.data;
  // The dashboard's refresh button (header) refreshes these stats too.
  const refreshStats = live.refresh;
  useEffect(() => {
    window.addEventListener(OWNER_REFRESH_EVENT, refreshStats);
    return () => window.removeEventListener(OWNER_REFRESH_EVENT, refreshStats);
  }, [refreshStats]);

  const stats = useMemo(() => {
    if (!report) return null;
    const allTx = report.transactions;
    const txs = allTx; // the report is already scoped (one salon, or everything when merged)
    let tot: Totals = totals(txs, report.expenses);
    // Yearly: add archived months (their detailed rows were cleared)
    if (period === 'yearly') tot = addTotals(tot, archiveTotals(report.archives.filter((a) => a.year === Number(data.today.slice(0, 4)))));
    const perBarber = Object.entries(groupBy(txs, (x) => x.barber_id)).map(([id, rows]) => ({ id, ...totals(rows, []) }));
    const bucket = period === 'yearly' ? (d: string) => d.slice(0, 7) : (d: string) => d;
    const series = Object.entries(groupBy(txs, (x) => bucket(x.business_date)))
      .map(([k, rows]) => ({ k, v: rows.reduce((a, r) => a + Number(r.final_price), 0) }))
      .sort((a, b) => a.k.localeCompare(b.k));
    if (period === 'yearly')
      for (const a of report.archives) {
        const k = `${a.year}-${String(a.month).padStart(2, '0')}`;
        const ex = series.find((s) => s.k === k);
        if (ex) ex.v += Number(a.total_revenue);
        else series.push({ k, v: Number(a.total_revenue) });
      }
    series.sort((a, b) => a.k.localeCompare(b.k));
    // Services per hour of day (activity)
    const hours = new Map<number, number>();
    for (const x of txs) {
      const h = Number(fmtTime(x.created_at).slice(0, 2));
      hours.set(h, (hours.get(h) || 0) + 1);
    }
    // Axis follows operating hours: one branch → its own hours; all branches → earliest open .. latest close.
    const scope = bId ? data.branches.filter((b) => b.id === bId) : data.branches.filter((b) => b.is_active);
    const openMin = scope.length ? Math.min(...scope.map((b) => timeToMin(b.open_time))) : 9 * 60;
    const closeMin = scope.length ? Math.max(...scope.map((b) => timeToMin(b.close_time))) : 21 * 60;
    const firstH = Math.floor(openMin / 60);
    const lastH = Math.max(firstH, Math.ceil(closeMin / 60) - 1); // last hour slot that starts before closing
    // Services recorded outside opening hours are not dropped silently: counted in a note under the chart.
    let outside = 0;
    for (const [h, n] of hours) if (h < firstH || h > lastH) outside += n;
    const hourly = Array.from({ length: lastH - firstH + 1 }, (_, i) => firstH + i).map((h) => {
      const n = hours.get(h) || 0;
      return {
        key: String(h),
        label: `${String(h).padStart(2, '0')}h`,
        value: n,
        tip: `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}:00 · ${n}`,
      };
    });
    const hourRange = { from: minToTime(openMin), to: minToTime(closeMin), outside };
    // services on credit not paid yet: in revenue, but not collected cash
    const openCredit = txs.filter((x) => x.is_credit && !x.credit_settled_at).reduce((a, x) => a + Number(x.final_price), 0);
    return { tot, perBarber, series, hourly, hourRange, openCredit };
  }, [report, period, data.today, bId, data.branches]);


  const pocket = data.expenses.filter((e) => e.paid_by === 'barber_pocket' && !e.reimbursed && !e.deleted_at).length;
  // what waits for the owner: one tap goes straight to it, nothing shown when all is done
  const todo = (
    [
      { go: 'barbers', icon: 'cash', label: t('todoHandover'), n: data.handovers?.length ?? 0 },
      { go: 'expenses', icon: 'cart', label: t('todoPocket'), n: pocket },
      { go: 'feedback', icon: 'stars', label: t('todoFeedback'), n: unseenFeedback(data) },
      { go: 'catalog', icon: 'gift', label: t('todoRedeem'), n: data.redemptions?.length ?? 0 },
    ] as const
  ).filter((x) => x.n > 0);

  return (
    <div className="space-y-4">
      {todo.length > 0 && (
        <Card className="space-y-2 border-2 border-brand-500">
          <h2 className="text-lg font-black">{t('todoTitle')}</h2>
          {todo.map((x) => (
            <button key={x.go} onClick={() => go(x.go)} className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-zinc-100 px-3 text-start dark:bg-zinc-800">
              <Icon3D name={x.icon} tone="amber" size="sm" />
              <span className="min-w-0 flex-1 text-lg font-bold">{x.label}</span>
              <span className="num grid h-8 min-w-8 place-items-center rounded-full bg-red-600 px-2 font-black text-white">{x.n}</span>
            </button>
          ))}
        </Card>
      )}

      <Tabs
        value={period}
        onChange={setPeriod}
        tabs={[
          { id: 'daily', label: t('today') },
          { id: 'weekly', label: t('weekly') },
          { id: 'monthly', label: t('monthly') },
          { id: 'yearly', label: t('yearly') },
        ]}
      />
      {merged ? (
        <p className="text-center text-base font-bold text-zinc-500">
          <Ico name="shop" size={14} /> {t('unifiedProject')}
        </p>
      ) : (
        data.branches.length > 1 && (
          <Select value={branchId} onChange={(e) => setBranchId(e.target.value)} aria-label={t('branch')}>
            <option value="">{t('allBranches')}</option>
            {data.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        )
      )}

      {!stats ? (
        <Spinner />
      ) : (
        <Card className="space-y-4">
          {/* the one number that matters, then where it comes from */}
          <div className="text-center">
            <div className="text-lg font-bold text-zinc-500">{t('ownerKeeps')}</div>
            <div className={cx('num text-5xl font-black', stats.tot.net < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400')}>{money(stats.tot.net)}</div>
          </div>
          <ul className="divide-y divide-zinc-200 text-lg dark:divide-zinc-800">
            {(
              [
                ['cash', t('moneyIn'), money(stats.tot.revenue), ''],
                ['scissors', t('forBarbers'), `− ${money(Number(stats.tot.commission) + Number(stats.tot.bonus))}`, ''],
                ['cart', t('expenses'), `− ${money(stats.tot.expenses)}`, ''],
                ['people', t('customersDone'), String(stats.tot.count), 'text-zinc-500'],
              ] as const
            ).map(([icon, label, v, c]) => (
              <li key={label} className={cx('flex items-center gap-3 py-2.5', c)}>
                <Ico name={icon} size={20} className="text-zinc-400" />
                <span className="flex-1 font-semibold">{label}</span>
                <span className="num font-black" dir="ltr">{v}</span>
              </li>
            ))}
          </ul>
          {stats.openCredit > 0 && (
            <p className="rounded-2xl bg-red-500/10 p-3 text-base font-bold text-red-700 dark:text-red-300">
              {t('creditOpenStat')}: <span className="num">{money(stats.openCredit)}</span>
            </p>
          )}
        </Card>
      )}

      {/* Live */}
      <Card>
        <h2 className="mb-1 flex items-center gap-2 text-lg font-extrabold"><Icon3D name="live" tone="green" size="sm" /> {t('liveNow')}</h2>
        {data.branches
          .filter((b) => b.is_active)
          .map((b) => (
            <div key={b.id}>
              {data.branches.length > 1 && <div className="pt-3 text-base font-bold text-zinc-500">{b.name}</div>}
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {(data.live[b.id] || []).map((x) => (
                  <li key={x.id}>
                    <Link href={qrById[x.id] ? `/admin/barber/${qrById[x.id]}` : '#barbers'} onClick={rememberReturn} className="flex min-h-16 items-center gap-3 py-2">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-lg font-black">{x.display_name}</span>
                        <span className="mt-0.5 block">{x.available ? <LiveStatusBadge b={x} /> : <Badge>{t('hiddenToday')}</Badge>}</span>
                      </span>
                      <span className="text-end text-base text-zinc-500">
                        <Ico name="people" /> <b className="num text-xl text-zinc-900 dark:text-zinc-100">{x.waitingCount}</b>
                      </span>
                      <Ico name="chevron" size={16} className="rotate-90 text-zinc-400" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
      </Card>

      {stats && (
        <Fold icon="chart" tone="sky" title={t('allDetails')}>
          <div className="space-y-6">
          {/* Charts: activity, revenue trend, money split, per barber */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <h3 className="mb-4 flex items-center gap-2 font-extrabold">
                <Icon3D name="clock" tone="sky" size="sm" /> {t('byHour')}
              </h3>
              <BarChart data={stats.hourly} labelEvery={stats.hourly.length > 14 ? 2 : 1} ariaLabel={t('byHour')} format={(v) => String(v)} />
              <p className="num mt-2 text-center text-[11px] text-zinc-500">
                <Ico name="clock" size={11} /> {stats.hourRange.from} → {stats.hourRange.to}
                {stats.hourRange.outside > 0 && (
                  <span className="ms-2 text-amber-600 dark:text-amber-400">· +{stats.hourRange.outside} {t('outsideHours')}</span>
                )}
              </p>
            </Card>
            <Card>
              <h3 className="mb-4 flex items-center gap-2 font-extrabold">
                <Icon3D name="growth" tone="green" size="sm" /> {t('revenueTrend')}
              </h3>
              {stats.series.length > 0 ? (
                <BarChart
                  data={stats.series.map((s) => ({ key: s.k, label: period === 'yearly' ? s.k.slice(5) : s.k.slice(8), value: Math.round(s.v), tip: money(s.v) }))}
                  labelEvery={stats.series.length > 16 ? 3 : 1}
                  ariaLabel={t('revenueTrend')}
                  format={(v) => money(v)}
                />
              ) : (
                <p className="py-10 text-center text-sm text-zinc-500">—</p>
              )}
            </Card>
            <Card>
              <h3 className="mb-4 flex items-center gap-2 font-extrabold">
                <Icon3D name="pie" tone="amber" size="sm" /> {t('moneySplit')}
              </h3>
              <StackBar
                format={money}
                parts={[
                  { key: 'commission', label: t('commission'), value: stats.tot.commission, color: 'var(--series-1)' },
                  { key: 'bonus', label: t('bonus_short'), value: stats.tot.bonus, color: 'var(--series-2)' },
                  { key: 'net', label: t('netProfit'), value: Math.max(0, stats.tot.net), color: 'var(--series-3)' },
                  { key: 'expenses', label: t('expenses'), value: stats.tot.expenses, color: 'var(--series-4)' },
                ]}
              />
            </Card>
            <Card>
              <h3 className="mb-4 flex items-center gap-2 font-extrabold">
                <Icon3D name="scissors" size="sm" /> {t('perBarber')}
              </h3>
              {stats.perBarber.length ? (
                <HBarList
                  format={money}
                  rows={[...stats.perBarber]
                    .sort((a, b) => b.revenue - a.revenue)
                    .map((r) => ({ key: r.id, label: names.barber[r.id] ?? '—', value: r.revenue, sub: t('services_count', { n: r.count }) }))}
                />
              ) : (
                <p className="py-10 text-center text-sm text-zinc-500">—</p>
              )}
            </Card>
          </div>

          <Card>
            <h3 className="mb-2 font-extrabold">{t('perBarber')}</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-zinc-500">
                  <tr className="text-start">
                    <th className="p-2 text-start">{t('barber')}</th>
                    <th className="p-2">{t('count')}</th>
                    <th className="p-2">{t('revenue')}</th>
                    <th className="p-2">{t('commission')}</th>
                    <th className="p-2">{t('shopShare')}</th>
                    <th className="p-2">{t('bonus_short')}</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.perBarber.map((r) => (
                    <tr key={r.id} className="border-t border-zinc-200 dark:border-zinc-800">
                      <td className="p-2 font-bold">{names.barber[r.id] ?? '—'}</td>
                      <td className="num p-2 text-center">{r.count}</td>
                      <td className="num p-2 text-center">{money(r.revenue)}</td>
                      <td className="num p-2 text-center">{money(r.commission)}</td>
                      <td className="num p-2 text-center">{money(r.shopShare)}</td>
                      <td className={cx('num p-2 text-center')}>{money(r.bonus)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          </div>
        </Fold>
      )}
    </div>
  );
}
