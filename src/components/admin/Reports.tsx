'use client';
import { useMemo, useState } from 'react';
import { usePrefs } from '@/components/Providers';
import { Badge, Button, Card, Field, Input, Select } from '@/components/ui';
import { apiGet } from '@/lib/api';
import { exportXlsx } from '@/lib/export';
import { downloadReport, reportFileName } from '@/lib/excelReport';
import { addDays, fmtTime } from '@/lib/time';
import { money } from '@/lib/format';
import { archiveTotals, groupBy, totals } from '@/lib/stats';
import { nameMaps, type Act, type AdminData, type ReportData } from './shared';
import { Ico, Icon3D } from '../Icon';

function monthRange(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  const from = `${ym}-01`;
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return { from, to: addDays(next, -1), y, m };
}

export function ReportsPanel({ data, act }: { data: AdminData; act: Act }) {
  const { t, ask, lang, toast, errText } = usePrefs();
  const names = nameMaps(data);
  const [from, setFrom] = useState(data.today.slice(0, 8) + '01');
  const [to, setTo] = useState(data.today);
  const [branchId, setBranchId] = useState('');
  const [busy, setBusy] = useState(false);
  const prevMonth = useMemo(() => addDays(data.today.slice(0, 8) + '01', -1).slice(0, 7), [data.today]);
  const [ym, setYm] = useState(prevMonth);
  const [downloaded, setDownloaded] = useState<string | null>(null);
  const svcName = Object.fromEntries(data.services.map((s) => [s.id, s.name_darja]));

  async function fetchReport(f: string, tt: string) {
    return apiGet<ReportData>(`/api/admin/report?from=${f}&to=${tt}${branchId ? `&branchId=${branchId}` : ''}`);
  }

  /** Rich dashboard-style workbook (see lib/excelReport.ts); the day(s) get marked as downloaded. */
  async function download(f: string, tt: string, _legacyName?: string) {
    void _legacyName;
    try {
      const r = await downloadReport({ data, from: f, to: tt, branchId: branchId || undefined, lang });
      toast(`${t("exportedOk")} · ${r.fileName}`);
    } catch (e) {
      toast(errText(e), "err");
      throw e;
    }
  }

  const [day, setDay] = useState(addDays(data.today, -1));

  const year = Number(data.today.slice(0, 4));
  const yearArchives = data.archives.filter((a) => a.year === year && (!branchId || a.branch_id === branchId));
  const archTot = archiveTotals(yearArchives);

  return (
    <div className="space-y-4">
      <Select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="max-w-xs">
        <option value="">{t('allBranches')}</option>
        {data.branches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </Select>

      {/* Daily report: one rich workbook per day (file named with the date) */}
      <Card className="space-y-3">
        <div className="flex items-center gap-3">
          <Icon3D name="excel" tone="green" size="sm" />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-extrabold">{t('dailyReport')}</h2>
            <p className="text-xs text-zinc-500">{t('dailyReportHint')}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('date')}>
            <Input type="date" value={day} max={data.today} onChange={(e) => setDay(e.target.value)} dir="ltr" />
          </Field>
          <Button onClick={() => download(day, day).catch(() => null)} disabled={!day}>
            <Ico name="excel" /> {reportFileName(day, day, branchId ? data.branches.find((b) => b.id === branchId)?.slug : undefined)}
          </Button>
        </div>
      </Card>

      {/* Anti-abuse: lift today's device / network blocks */}
      <Card className="flex flex-wrap items-center gap-3">
        <Icon3D name="lock" tone="red" size="sm" />
        <div className="min-w-0 flex-1">
          <div className="font-black">{t('abuseBlocks')}</div>
          <div className="text-xs text-zinc-500">{t('abuseBlocksHint')}</div>
        </div>
        <Button
          size="sm"
          variant="soft"
          onClick={async () => (await ask({ message: t('abuseClearConfirm'), confirmLabel: t('abuseClear') })) && act({ type: 'clear_client_blocks' }).catch(() => null)}
        >
          <Ico name="regenerate" /> {t('abuseClear')}
        </Button>
      </Card>

      {/* Custom range export */}
      <Card className="space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-extrabold"><Icon3D name="excel" size="sm" /> {t('exportExcel')}</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label={t('from')}>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} dir="ltr" />
          </Field>
          <Field label={t('to')}>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} dir="ltr" />
          </Field>
          <div className="col-span-2 flex items-end">
            <Button
              className="w-full"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await download(from, to, `alami-report-${from}_${to}`).catch(() => {});
                setBusy(false);
              }}
            >
              <Ico name="excel" /> {t('exportExcel')}
            </Button>
          </div>
        </div>
      </Card>

      {/* Monthly reset */}
      <Card className="space-y-3 border-red-500/40">
        <h2 className="flex items-center gap-2 text-lg font-extrabold"><Icon3D name="archive" size="sm" /> {t('resetMonth')}</h2>
        <p className="text-sm text-zinc-500">{t('resetMonthHint')}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('month')}>
            <Input type="month" value={ym} max={data.today.slice(0, 7)} onChange={(e) => (setYm(e.target.value), setDownloaded(null))} dir="ltr" />
          </Field>
          <div className="flex items-end">
            <Button
              variant="soft"
              className="w-full"
              disabled={busy || !ym}
              onClick={async () => {
                setBusy(true);
                const r = monthRange(ym);
                try {
                  await download(r.from, r.to, `alami-month-${ym}${branchId ? '-' + (names.branch[branchId] ?? '') : ''}`);
                  setDownloaded(`${ym}|${branchId}`);
                } catch {}
                setBusy(false);
              }}
            >
              {t('downloadFirst')}
            </Button>
          </div>
          <div className="flex items-end">
            <Button
              variant="danger"
              className="w-full"
              disabled={busy || downloaded !== `${ym}|${branchId}`}
              onClick={async () => {
                if (!(await ask({ title: t('resetMonth'), message: t('resetConfirm', { m: ym }), danger: true, confirmLabel: t('resetMonth') }))) return;
                const r = monthRange(ym);
                setBusy(true);
                await act({ type: 'archive_month', year: r.y, month: r.m, branchId: branchId || undefined }).catch(() => {});
                setDownloaded(null);
                setBusy(false);
              }}
            >
              {t('thenReset')}
            </Button>
          </div>
        </div>
      </Card>

      {/* Annual summary */}
      <Card>
        <h2 className="mb-2 text-lg font-extrabold">
          <Ico name="growth" /> {t('annualSummary')} {year} <Badge>{t('archived')}</Badge>
        </h2>
        <div className="mb-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <div>
            {t('revenue')}: <b className="num">{money(archTot.revenue)}</b>
          </div>
          <div>
            {t('commission')}: <b className="num">{money(archTot.commission)}</b>
          </div>
          <div>
            {t('expenses')}: <b className="num">{money(archTot.expenses)}</b>
          </div>
          <div>
            {t('netProfit')}: <b className="num">{money(archTot.net)}</b>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-zinc-500">
              <tr>
                <th className="p-2 text-start">{t('month')}</th>
                <th className="p-2 text-start">{t('branch')}</th>
                <th className="p-2">{t('transactions')}</th>
                <th className="p-2">{t('revenue')}</th>
                <th className="p-2">{t('shopShare')}</th>
                <th className="p-2">{t('expenses')}</th>
                <th className="p-2">{t('netProfit')}</th>
              </tr>
            </thead>
            <tbody>
              {data.archives
                .filter((a) => !branchId || a.branch_id === branchId)
                .map((a) => (
                  <tr key={a.id} className="border-t border-zinc-200 dark:border-zinc-800">
                    <td className="num p-2">
                      {a.year}-{String(a.month).padStart(2, '0')}
                    </td>
                    <td className="p-2">{names.branch[a.branch_id]}</td>
                    <td className="num p-2 text-center">{a.transactions_count}</td>
                    <td className="num p-2 text-center">{money(a.total_revenue)}</td>
                    <td className="num p-2 text-center">{money(a.total_shop_share)}</td>
                    <td className="num p-2 text-center">{money(a.total_expenses)}</td>
                    <td className="num p-2 text-center font-black">{money(a.net_profit)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {data.archives.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            className="mt-3"
            onClick={() =>
              exportXlsx(`alami-annual-${year}`, {
                Annual: data.archives.map((a) => ({
                  year: a.year,
                  month: a.month,
                  [t('branch')]: names.branch[a.branch_id],
                  [t('transactions')]: a.transactions_count,
                  [t('revenue')]: Number(a.total_revenue),
                  [t('commission')]: Number(a.total_commission),
                  [t('shopShare')]: Number(a.total_shop_share),
                  [t('bonus_short')]: Number(a.total_bonus ?? 0),
                  [t('expenses')]: Number(a.total_expenses),
                  [t('netProfit')]: Number(a.net_profit),
                })),
              })
            }
          >
            <Ico name="excel" /> {t('exportExcel')}
          </Button>
        )}
      </Card>
    </div>
  );
}
