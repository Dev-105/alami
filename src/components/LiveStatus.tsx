'use client';
import { usePrefs } from './Providers';
import { Ico, type IconName } from './Icon';
import { Badge } from './ui';
import { useNow } from '@/lib/hooks';
import { liveStatus, shopOpen, type LiveStatus, type StatusInput } from '@/lib/status';
import { addDays, businessDate, dowOf, fmtTime } from '@/lib/time';
import { dayNames } from '@/config/i18n';
import { cx } from '@/lib/format';

const TONE: Record<LiveStatus, 'green' | 'amber' | 'red'> = { open: 'green', break: 'amber', closed: 'red', done: 'red' };
const ICON: Record<LiveStatus, IconName> = { open: 'chair', break: 'coffee', closed: 'lock', done: 'lock' };

/** Live barber status (open / break / closed) from the clock + rest times; updates by itself. */
export function useLiveStatus(b: StatusInput) {
  const now = useNow(30_000);
  return liveStatus(b, now);
}

export function LiveStatusBadge({ b, withUntil = true }: { b: StatusInput; withUntil?: boolean }) {
  const { t } = usePrefs();
  const s = useLiveStatus(b);
  const label = s.status === 'open' ? t('statusOpen') : s.status === 'break' ? t('statusBreak') : s.status === 'done' ? t('statusDone') : t('statusClosed');
  return (
    <Badge tone={TONE[s.status]}>
      <Ico name={ICON[s.status]} size={11} /> {label}
      {withUntil && s.until && (
        <span className="num opacity-80">
          {' '}
          · {s.status === 'open' ? t('statusUntil', { t: fmtTime(s.until) }) : t('statusFrom', { t: fmtTime(s.until) })}
        </span>
      )}
    </Badge>
  );
}

export function liveIcon(b: StatusInput, now = Date.now()): { icon: IconName; tone: 'green' | 'amber' | 'red' } {
  const s = liveStatus(b, now).status;
  return { icon: ICON[s], tone: TONE[s] };
}

/** Shop open / closed right now (by its hours). */
export function ShopStatus({ openAt, closeAt }: { openAt: number; closeAt: number }) {
  const { t } = usePrefs();
  const now = useNow(30_000);
  const open = shopOpen(openAt, closeAt, now);
  return (
    <Badge tone={open ? 'green' : 'red'}>
      <Ico name={open ? 'shop' : 'lock'} size={11} /> {open ? t('shopOpenUntil', { t: fmtTime(closeAt) }) : now < openAt ? t('shopOpensAt', { t: fmtTime(openAt) }) : t('shopClosedNow')}
    </Badge>
  );
}

/** "Today: Wednesday 03/12 · Tomorrow: Thursday 04/12" – the day changes at 00:00. */
export function DayIndicator({ className }: { className?: string }) {
  const { t, lang } = usePrefs();
  useNow(60_000);
  const today = businessDate();
  const tmr = addDays(today, 1);
  const names = dayNames(lang);
  const fmt = (d: string) => `${names[dowOf(d)]} ${d.slice(8, 10)}/${d.slice(5, 7)}`;
  return (
    <div className={cx('flex flex-wrap items-center gap-1.5 text-xs font-bold', className)}>
      <span className="day-chip day-chip-today">
        <Ico name="calendar" size={11} /> {t('dayToday')}: <span className="num">{fmt(today)}</span>
      </span>
      <span className="day-chip">
        {t('dayTomorrow')}: <span className="num">{fmt(tmr)}</span>
      </span>
    </div>
  );
}
