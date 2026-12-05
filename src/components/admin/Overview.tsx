'use client';
import Link from 'next/link';
import { rememberReturn } from '@/lib/walletNav';
import { useEffect, useMemo, useState } from 'react';
import { usePrefs } from '@/components/Providers';
import { Badge, Card, Select, Spinner, Stat, Tabs } from '@/components/ui';
import { useLiveData } from '@/lib/hooks';
import { alamiConfig } from '@/config/alami.config';
import { fmtTime, minToTime, monthStart, timeToMin, weekStart } from '@/lib/time';
import { cx, money } from '@/lib/format';
import { addTotals, archiveTotals, groupBy, totals, type Totals } from '@/lib/stats';
import { nameMaps, type AdminData, type ReportData } from './shared';
import { Ico, Icon3D } from '../Icon';
import { BarChart, HBarList, StackBar } from '../charts';
import { DayIndicator, LiveStatusBadge } from '../LiveStatus';

type Period = 'daily' | 'weekly' | 'monthly' | 'yearly';
const VIEW_KEY = 'alami-owner-overview-view';
export const OWNER_REFRESH_EVENT = 'alami-owner-refresh';

export function rangeFor(period: Period, today: string): { from: string; to: string } {
  if (period === 'daily') return { from: today, to: today };
  if (period === 'weekly') return { from: weekStart(today), to: today };
  if (period === 'monthly') return { from: monthStart(today), to: today };
  return { from: `${today.slice(0, 4)}-01-01`, to: today };
}

export function Overview({ data }: { data: AdminData }) {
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
    cooldownSec: alamiConfig.timing.ownerLockSeconds,
    manualOnly: true,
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


  return (
    <div className="space-y-4">
      {/* Live */}
      <Card>
        <h2 className="flex items-center gap-2 mb-3 text-lg font-extrabold"><Icon3D name="live" size="sm" /> {t('liveNow')}</h2>
        <DayIndicator className="mb-3" />
        <div className="grid gap-3 sm:grid-cols-2">
          {data.branches
            .filter((b) => b.is_active)
            .map((b) => (
              <div key={b.id} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
                <div className="mb-2 font-black"><Ico name="shop" /> {b.name}</div>
                <ul className="space-y-1 text-sm">
                  {(data.live[b.id] || []).map((x) => (
                    <li key={x.id} className="flex items-center gap-2">
                      {qrById[x.id] ? (
                        <Link href={`/admin/barber/${qrById[x.id]}`} onClick={rememberReturn} className="flex flex-1 items-center gap-1 font-bold hover:text-brand-600 dark:hover:text-brand-400">
                          {x.display_name} <Ico name="wallet" size={12} className="opacity-50" />
                        </Link>
                      ) : (
                        <span className="flex-1 font-bold">{x.display_name}</span>
                      )}
                      {!x.available && <Badge tone="zinc">{t('hiddenToday')}</Badge>}
                      <LiveStatusBadge b={x} />
                      <span className="text-zinc-500">
                        <Ico name="people" /> {x.waitingCount} · <span className="num">{fmtTime(x.nextFreeAt)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </div>
      </Card>

      {/* Stats */}
      <div className="flex flex-wrap items-center gap-2">
        <Tabs
          value={period}
          onChange={setPeriod}
          tabs={[
            { id: 'daily', label: t('daily') },
            { id: 'weekly', label: t('weekly') },
            { id: 'monthly', label: t('monthly') },
            { id: 'yearly', label: t('yearly') },
          ]}
        />
        {merged ? (
          <span className="chip bg-brand-500 px-3 py-1.5 text-xs font-black text-zinc-950">
            <Ico name="shop" size={12} /> {t('unifiedProject')}
          </span>
        ) : (
          <Select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="w-auto">
            <option value="">{t('allBranches')}</option>
            {data.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        )}
        <span className="num text-sm text-zinc-500">
          {from} → {to}
        </span>
      </div>

      {!stats ? (
        <Spinner />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label={t('revenue')} value={money(stats.tot.revenue)} tone="amber" />
            <Stat label={t('commission')} value={money(stats.tot.commission)} />
            <Stat label={t('shopShare')} value={money(stats.tot.shopShare)} />
            <Stat label={t('expenses')} value={money(stats.tot.expenses)} tone="red" />
            <Stat label={merged ? t('netProfitMerged') : t('netProfit')} value={money(stats.tot.net)} tone={stats.tot.net < 0 ? 'red' : 'green'} />
            <Stat label={t('bonus_short')} value={money(stats.tot.bonus)} />
            <Stat label={t('transactions')} value={stats.tot.count} />
            {stats.openCredit > 0 && <Stat label={t('creditOpenStat')} value={money(stats.openCredit)} tone="red" />}
            {stats.openCredit > 0 && <Stat label={t('collectedStat')} value={money(stats.tot.revenue - stats.openCredit)} tone="green" />}
          </div>

          {/* Charts: activity, revenue trend, money split, per barber */}
          <div className="grid gap-4 lg:grid-cols-2">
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
        </>
      )}
    </div>
  );
}
