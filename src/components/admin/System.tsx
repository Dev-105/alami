'use client';
import { usePrefs } from '@/components/Providers';
import { Button, Card, Toggle } from '@/components/ui';
import { Ico, Icon3D, type IconName } from '@/components/Icon';
import { cx, money } from '@/lib/format';
import { fmtDateTime, fmtTime } from '@/lib/time';
import type { I18nKey } from '@/config/i18n';
import type { Act, AdminData } from './shared';

/** Global switches for the whole app (all salons). */
export function SystemToggles({ data, act }: { data: AdminData; act: Act }) {
  const { t } = usePrefs();
  const s = data.settings ?? {};
  const rows: { key: string; on: boolean; icon: IconName; title: I18nKey; onText: I18nKey; offText: I18nKey }[] = [
    { key: 'points_enabled', on: s.points_enabled !== false, icon: 'coin', title: 'sysPoints', onText: 'sysPointsOn', offText: 'sysPointsOff' },
    { key: 'attendance_enabled', on: s.attendance_enabled === true, icon: 'stopwatch', title: 'sysAttendance', onText: 'sysAttendanceOn', offText: 'sysAttendanceOff' },
    { key: 'auto_progress', on: s.auto_progress !== false, icon: 'magic', title: 'sysAuto', onText: 'sysAutoOn', offText: 'sysAutoOff' },
  ];
  return (
    <>
      {rows.map((r) => (
        <Card key={r.key} className={'flex items-center gap-3'}>
          <Icon3D name={r.icon} tone={r.on ? 'amber' : 'zinc'} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="text-lg font-black">{t(r.title)}</div>
            <div className="text-base text-zinc-500">{t(r.on ? r.onText : r.offText)}</div>
          </div>
          <Toggle checked={r.on} onChange={(v) => act({ type: 'set_setting', key: r.key, value: v }).catch(() => null)} label={r.on ? t('sysOn') : t('sysOff')} />
        </Card>
      ))}
    </>
  );
}

/** "تسليم رصيد": barbers who sent their balance to the owner and wait for the cash. Not salon income. */
export function Handovers({ data, act }: { data: AdminData; act: Act }) {
  const { t, ask } = usePrefs();
  const rows = data.handovers ?? [];
  if (!rows.length) return null;
  const name = (id: string) => data.barbers.find((b) => b.id === id)?.display_name ?? '—';
  return (
    <Card className="space-y-3 border-2 border-sky-500/50">
      <div className="flex items-center gap-3">
        <Icon3D name="cash" tone="sky" size="sm" />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-black">{t('handoverDue')}</h2>
          <p className="text-sm text-zinc-500">{t('handoverDueHint')}</p>
        </div>
      </div>
      {rows.map((r) => (
        <div key={r.id} className="space-y-2 rounded-2xl bg-zinc-100 p-3 dark:bg-zinc-800">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <div className="truncate font-black">{name(r.from_barber)}</div>
              <div className="num text-end text-xs text-zinc-500">{fmtDateTime(r.created_at)}</div>
            </div>
            <div className="num text-2xl font-black">{money(r.amount)}</div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button
              variant="success"
              onClick={async () =>
                (await ask({ message: t('handoverPaidAsk', { n: name(r.from_barber), a: money(r.amount) }) })) && act({ type: 'handover_resolve', id: r.id, status: 'paid' }).catch(() => null)
              }
            >
              <Ico name="check" /> {t('handoverPaid')}
            </Button>
            <Button
              variant="ghost"
              onClick={async () => (await ask({ message: t('handoverReturnAsk', { n: name(r.from_barber) }) })) && act({ type: 'handover_resolve', id: r.id, status: 'returned' }).catch(() => null)}
            >
              <Ico name="back" /> {t('handoverReturn')}
            </Button>
          </div>
        </div>
      ))}
    </Card>
  );
}

/** Today's arrivals (only while the attendance switch is ON). */
export function AttendanceToday({ data }: { data: AdminData }) {
  const { t } = usePrefs();
  if (data.settings?.attendance_enabled !== true) return null;
  const rows = data.attendance ?? [];
  return (
    <Card className="space-y-2">
      <h2 className="flex items-center gap-2 text-lg font-black">
        <Icon3D name="stopwatch" tone="amber" size="sm" /> {t('attToday')}
      </h2>
      {data.barbers
        .filter((b) => !b.is_frozen)
        .map((b) => {
          const a = rows.find((x) => x.barber_id === b.id);
          return (
            <div key={b.id} className="flex items-center gap-2 rounded-xl bg-zinc-100 px-3 py-2.5 text-sm dark:bg-zinc-800">
              <span className="min-w-0 flex-1 truncate font-bold">{b.display_name}</span>
              {a ? (
                <>
                  <span className="num">{fmtTime(a.check_in_at)}</span>
                  <span className={cx('font-black', a.kind === 'late' ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300')}>
                    {a.kind === 'late'
                      ? t(a.refunded_at ? 'attLateBack' : 'attLateShort', { m: a.minutes, a: money(a.amount) })
                      : a.kind === 'early'
                        ? t('attEarlyShort', { a: money(a.amount) })
                        : t('attOnTime')}
                  </span>
                </>
              ) : (
                <span className="text-zinc-500">{t('attNotYet')}</span>
              )}
            </div>
          );
        })}
    </Card>
  );
}
