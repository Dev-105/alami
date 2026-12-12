'use client';
import { usePrefs } from '@/components/Providers';
import { Button, Card } from '@/components/ui';
import { Ico, Icon3D } from '@/components/Icon';
import { money } from '@/lib/format';
import { fmtTime } from '@/lib/time';

export interface ShiftInfo {
  today: { kind: 'on_time' | 'late' | 'early'; minutes: number; amount: number; refunded: boolean; refundAt: string | null } | null;
  startAt: number;
  now: { kind: 'on_time' | 'late' | 'early'; minutes: number };
  canCheckIn: boolean;
}
export interface AutoClosed {
  id: string;
  client_name: string;
  queue_number: number;
  status: 'no_show' | 'done';
  expected_price: number;
}

/** Arrival of the day: one big "بديت الخدمة" button, then a short calm result. */
export function ShiftCard({ shift, onCheckIn }: { shift: ShiftInfo; onCheckIn: () => unknown }) {
  const { t } = usePrefs();
  if (shift.canCheckIn)
    return (
      <Card className="space-y-3 border-2 border-brand-500/60 text-center">
        <p className="font-bold">
          {t('attStartsAt')} <span className="num font-black">{fmtTime(shift.startAt)}</span>
        </p>
        <Button size="lg" className="w-full" onClick={onCheckIn}>
          <Ico name="play" /> {t('attCheckIn')}
        </Button>
      </Card>
    );
  const a = shift.today;
  if (!a) return null;
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-zinc-100 p-3 dark:bg-zinc-900">
      <Icon3D name={a.kind === 'late' ? 'clock' : 'check'} tone={a.kind === 'late' && !a.refunded ? 'amber' : 'green'} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="font-black">
          {a.kind === 'late' ? t('attLate', { m: a.minutes, a: money(a.amount) }) : a.kind === 'early' ? t('attEarly', { a: money(a.amount) }) : t('attOnTime')}
        </div>
        {a.kind === 'late' && <div className="text-sm text-zinc-500">{a.refunded ? t('attReturned') : t('attBackAt', { t: fmtTime(a.refundAt) })}</div>}
      </div>
    </div>
  );
}

/** Turns the app closed because "بدا" / "سالا" was forgotten – the barber keeps the last word. */
export function AutoClosedCard({ rows, onRestore, onCheckPrice }: { rows: AutoClosed[]; onRestore: (id: string) => unknown; onCheckPrice: () => void }) {
  const { t } = usePrefs();
  if (!rows.length) return null;
  return (
    <Card className="space-y-3 border-amber-500/60">
      <h2 className="flex items-center gap-2 text-lg font-extrabold">
        <Icon3D name="magic" tone="amber" size="sm" /> {t('autoTitle')}
      </h2>
      {rows.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-2xl bg-zinc-100 p-3 dark:bg-zinc-800">
          <div className="min-w-0 flex-1">
            <div className="truncate font-black">
              <span className="num">{r.queue_number}</span> · {r.client_name}
            </div>
            <div className="text-sm text-zinc-500">{r.status === 'done' ? t('autoDone', { a: money(r.expected_price) }) : t('autoOut')}</div>
          </div>
          {r.status === 'done' ? (
            <Button variant="soft" onClick={onCheckPrice}>
              <Ico name="edit" /> {t('autoCheckPrice')}
            </Button>
          ) : (
            <Button variant="soft" onClick={() => onRestore(r.id)}>
              <Ico name="back" /> {t('autoRestore')}
            </Button>
          )}
        </div>
      ))}
    </Card>
  );
}
