'use client';
import { useEffect } from 'react';
import { usePrefs } from '@/components/Providers';
import { Button } from '@/components/ui';
import { Ico, Icon3D } from '@/components/Icon';
import { useLiveData } from '@/lib/hooks';
import { downloadReport, reportFileName } from '@/lib/excelReport';
import { money } from '@/lib/format';
import { OWNER_REFRESH_EVENT } from './Overview';
import type { AdminData } from './shared';

interface Pending {
  available: boolean;
  pending: { date: string; services: number; revenue: number }[];
}

/**
 * Top-of-dashboard reminder: finished days whose Excel report was never downloaded.
 * Each date downloads its own file (Alami_Noba_YYYY-MM-DD.xlsx) and disappears once exported.
 */
export function PendingExports({ data }: { data: AdminData }) {
  const { t, lang, toast, errText } = usePrefs();
  // light query, once per dashboard visit (no background polling)
  const live = useLiveData<Pending>('/api/admin/exports', { snapshotKey: 'admin-pending-exports', autoRefresh: false });
  const reload = live.reload;

  useEffect(() => {
    window.addEventListener('alami-exports-changed', reload);
    window.addEventListener(OWNER_REFRESH_EVENT, reload);
    return () => {
      window.removeEventListener('alami-exports-changed', reload);
      window.removeEventListener(OWNER_REFRESH_EVENT, reload);
    };
  }, [reload]);

  const list = live.data?.available ? live.data.pending : [];
  if (!list.length) return null;

  const one = async (date: string) => {
    try {
      const r = await downloadReport({ data, from: date, to: date, lang });
      toast(`${t('exportedOk')} · ${r.fileName}`);
    } catch (e) {
      toast(errText(e), 'err');
    }
  };

  return (
    <div role="alert" className="space-y-3 rounded-3xl border-2 border-amber-500/60 bg-amber-50 p-4 dark:bg-amber-500/10">
      <div className="flex flex-wrap items-center gap-3">
        <Icon3D name="excel" tone="amber" />
        <div className="min-w-0 flex-1">
          <div className="font-black">
            {t('pendingExportsTitle')} <span className="num rounded-full bg-amber-500 px-2 text-xs text-zinc-950">{list.length}</span>
          </div>
          <div className="text-xs text-zinc-600 dark:text-zinc-300">{t('pendingExportsHint')}</div>
        </div>
        {list.length > 1 && (
          <Button
            size="sm"
            onClick={async () => {
              // oldest first, one file per day
              for (const p of [...list].reverse()) await one(p.date);
            }}
          >
            <Ico name="download" /> {t('downloadAll')}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {list.slice(0, 14).map((p) => (
          <Button key={p.date} size="sm" variant="soft" onClick={() => one(p.date)} title={reportFileName(p.date, p.date)}>
            <Ico name="excel" size={14} />
            <span className="num">{p.date}</span>
            {p.services > 0 && (
              <span className="num text-xs opacity-70">
                · {p.services} · {money(p.revenue)}
              </span>
            )}
          </Button>
        ))}
        {list.length > 14 && <span className="self-center text-xs text-zinc-500">+{list.length - 14}</span>}
      </div>
    </div>
  );
}
