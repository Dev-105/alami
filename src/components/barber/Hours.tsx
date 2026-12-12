'use client';
import { useState } from 'react';
import { usePrefs } from '@/components/Providers';
import { Badge, Button, Card, Field, Input, Modal } from '@/components/ui';
import { Ico, Icon3D } from '@/components/Icon';
import { dayNames } from '@/config/i18n';
import { barberFrame, insideFrame } from '@/lib/schedule';
import { cx } from '@/lib/format';
import type { Barber } from '@/lib/types';

/** Monday first: the way the week is thought of in the shop. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

type B = Pick<Barber, 'work_start' | 'work_end' | 'work_days' | 'day_hours'>;

/**
 * The barber's own start / end per weekday, inside the timeframe the owner allows.
 * Days with the same hours are one line, so "every day the same" stays one line.
 */
export function HoursCard({ barber, branch, onSave }: { barber: B; branch: { open_time: string; close_time: string }; onSave: (body: Record<string, unknown>) => Promise<unknown> }) {
  const { t, lang } = usePrefs();
  const names = dayNames(lang);
  const frame = barberFrame(barber, branch);
  const allowed = WEEK.filter((d) => !barber.work_days?.length || barber.work_days.includes(d));
  const [edit, setEdit] = useState<{ days: number[]; start: string; end: string } | null>(null);

  const of = (d: number): [string, string] => {
    const own = barber.day_hours?.days?.[d];
    return own && insideFrame(own[0], own[1], frame) ? own : [frame.open_time, frame.close_time];
  };
  const groups: { key: string; days: number[]; h: [string, string] }[] = [];
  for (const d of allowed) {
    const h = of(d);
    const g = groups.find((x) => x.key === h.join());
    if (g) g.days.push(d);
    else groups.push({ key: h.join(), days: [d], h });
  }
  const ok = !!edit && edit.days.length > 0 && !!edit.start && !!edit.end && insideFrame(edit.start, edit.end, frame);
  const everyDay = !!edit && edit.days.length === allowed.length;

  return (
    <Card className="space-y-3">
      <h2 className="flex items-center gap-2 text-xl font-extrabold">
        <Icon3D name="clock" size="sm" /> {t('myHours')}
      </h2>
      <p className="text-sm text-zinc-500">
        {t('myHoursFrame')} <span className="num font-bold">{frame.open_time} → {frame.close_time}</span>
      </p>
      <ul className="space-y-2">
        {groups.map((g) => (
          <li key={g.key}>
            <button
              className="flex min-h-16 w-full items-center gap-3 rounded-2xl bg-zinc-100 px-4 py-3 text-start dark:bg-zinc-800"
              onClick={() => setEdit({ days: g.days, start: g.h[0], end: g.h[1] })}
            >
              <span className="min-w-0 flex-1 text-base font-bold">{g.days.length === 7 ? t('everyDay') : g.days.map((d) => names[d]).join('، ')}</span>
              <span className="num whitespace-nowrap text-lg font-black">{g.h[0]} → {g.h[1]}</span>
              <Ico name="edit" size={16} className="text-brand-600 dark:text-brand-400" />
            </button>
          </li>
        ))}
      </ul>
      <Button variant="soft" size="lg" className="w-full" onClick={() => setEdit({ days: [], start: frame.open_time, end: frame.close_time })}>
        <Ico name="plus" /> {t('myHoursOther')}
      </Button>

      {edit && (
        <Modal open onClose={() => setEdit(null)} title={t('myHours')}>
          <div className="space-y-5">
            <div>
              <div className="label">{t('myHoursPick')}</div>
              <div className="grid grid-cols-3 gap-2">
                <Chip on={everyDay} wide onClick={() => setEdit({ ...edit, days: everyDay ? [] : allowed })}>
                  {t('allDays')}
                </Chip>
                {allowed.map((d) => (
                  <Chip key={d} on={edit.days.includes(d)} onClick={() => setEdit({ ...edit, days: edit.days.includes(d) ? edit.days.filter((x) => x !== d) : [...edit.days, d] })}>
                    {names[d]}
                  </Chip>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('ownStart')}>
                <Input type="time" value={edit.start} onChange={(e) => setEdit({ ...edit, start: e.target.value })} dir="ltr" className="min-h-14 text-xl font-bold" />
              </Field>
              <Field label={t('ownEnd')}>
                <Input type="time" value={edit.end} onChange={(e) => setEdit({ ...edit, end: e.target.value })} dir="ltr" className="min-h-14 text-xl font-bold" />
              </Field>
            </div>
            {edit.start && edit.end && !insideFrame(edit.start, edit.end, frame) && (
              <p className="text-base font-bold text-red-600 dark:text-red-400">
                {t('errHoursOutside')} <span className="num">({frame.open_time} → {frame.close_time})</span>
              </p>
            )}
            <Badge tone="blue" className="!whitespace-normal !text-sm">{t('myHoursTomorrow')}</Badge>
            <Button
              size="lg"
              className="w-full"
              disabled={!ok}
              onClick={() => onSave({ days: edit.days, start: edit.start, end: edit.end }).then(() => (setEdit(null), true), () => false)}
            >
              {t('save')}
            </Button>
          </div>
        </Modal>
      )}
    </Card>
  );
}

function Chip({ on, wide, onClick, children }: { on: boolean; wide?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cx('min-h-12 rounded-xl px-2 text-base font-bold', wide && 'col-span-3', on ? 'bg-brand-500 text-zinc-950' : 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300')}
    >
      {children}
    </button>
  );
}
