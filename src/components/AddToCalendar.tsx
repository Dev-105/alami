'use client';
import { useEffect, useRef, useState } from 'react';
import { usePrefs } from './Providers';
import { Ico } from './Icon';
import { fmtTime } from '@/lib/time';
import { addToCalendar, isIOS, type CalEvent } from '@/lib/calendar';

const DISMISS_KEY = 'alami-cal-dismissed';
const COUNTDOWN = 10;

export interface CalDetails {
  number: number;
  salon: string;
  barber: string;
  date: string; // YYYY-MM-DD
}

/**
 * "أضف في التقويم" card at the bottom (~60 % width, larger, with the appointment details).
 * iPhone → .ics with a 30-min reminder (Apple Calendar), others → Google Calendar template,
 * always in a NEW tab (noopener,noreferrer) so the ticket page stays open.
 * With `countdown` (a ticket just taken): 10 s to read the details, then the calendar opens
 * by itself – unless the customer taps it first or closes the card (✕).
 * Added / closed is remembered per ticket on this device.
 */
export function AddToCalendarPill({ code, event, details, countdown = false }: { code: string; event: CalEvent | null; details?: CalDetails; countdown?: boolean }) {
  const { t } = usePrefs();
  const [hidden, setHidden] = useState(true);
  const [ios, setIos] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const fired = useRef(false);

  useEffect(() => {
    setIos(isIOS());
    try {
      const done: string[] = JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]');
      setHidden(done.includes(code));
      if (countdown && !done.includes(code)) setLeft(COUNTDOWN);
    } catch {
      setHidden(false);
    }
  }, [code, countdown]);

  const remember = () => {
    try {
      const done: string[] = JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]');
      localStorage.setItem(DISMISS_KEY, JSON.stringify([...done.filter((c) => c !== code), code].slice(-30)));
    } catch {}
    setHidden(true);
    setLeft(null);
  };

  /** user tap: open now (new tab) and close the card */
  const open = () => {
    if (!event) return;
    fired.current = true;
    addToCalendar(event);
    remember();
  };

  // 10 → 0, then open the calendar in a new tab. The card stays (button still tappable) in case
  // the browser blocked the automatic popup; it no longer counts down.
  useEffect(() => {
    if (left === null || hidden || !event) return;
    if (left <= 0) {
      if (!fired.current) {
        fired.current = true;
        addToCalendar(event);
      }
      setLeft(null);
      return;
    }
    const id = setTimeout(() => setLeft((x) => (x === null ? null : x - 1)), 1000);
    return () => clearTimeout(id);
  }, [left, hidden, event]);

  if (hidden || !event) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 z-30 flex justify-center px-3" style={{ bottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))' }}>
      <div
        role="dialog"
        aria-label={t('addToCalendar')}
        className="cal-card pointer-events-auto panel-in w-[60%] min-w-[300px] max-w-md overflow-hidden rounded-3xl"
      >
        {/* appointment details ("المواعيد") */}
        <div className="flex items-start gap-3 p-4 pb-3">
          <div className="cal-date flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl">
            <Ico name="calendar" size={18} />
            <span className="num text-[11px] font-black" dir="ltr">
              {details?.date.slice(5).replace('-', '/')}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-zinc-500">{t('yourAppointment')}</div>
            <div className="num text-2xl font-black leading-tight text-brand-600 dark:text-brand-400">~{fmtTime(event.start)}</div>
            {details && (
              <div className="mt-0.5 truncate text-sm font-bold">
                {t('yourTicket')} #{details.number} · {details.salon}
              </div>
            )}
            {details && <div className="truncate text-xs text-zinc-500">{details.barber}</div>}
          </div>
          <button onClick={remember} aria-label={t('close')} title={t('close')} className="-me-1 -mt-1 rounded-xl p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">
            <Ico name="x" size={16} />
          </button>
        </div>
        <button onClick={open} className="btn3d btn3d-primary relative mx-4 mb-3 flex w-[calc(100%-2rem)] items-center justify-center gap-2 overflow-hidden rounded-2xl py-3.5 text-base font-black">
          {left !== null && <span className="cal-progress absolute inset-y-0 start-0 bg-black/15" style={{ animationDuration: `${COUNTDOWN}s` }} aria-hidden />}
          <Ico name="calendar" size={20} className="relative" /> <span className="relative">{t('addToCalendar')}</span>
          <span className="relative rounded-md bg-black/10 px-1.5 py-0.5 text-[10px] font-bold">{ios ? 'iPhone' : 'Google'}</span>
        </button>
        <div className="px-4 pb-3 text-center text-xs font-bold text-zinc-500" aria-live="polite">
          {left !== null && left > 0 ? t('calendarRedirect', { n: left }) : t('calendarReminderNote')}
        </div>
      </div>
    </div>
  );
}
