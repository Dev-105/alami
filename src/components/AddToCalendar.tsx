'use client';
import { useEffect, useState } from 'react';
import { usePrefs } from './Providers';
import { Ico } from './Icon';
import { addToCalendar, isIOS, type CalEvent } from '@/lib/calendar';

const DISMISS_KEY = 'alami-cal-dismissed';

/**
 * Bottom pill (~60 % width) right after taking a turn: "أضف في التقويم".
 * iPhone → .ics with a 30-min reminder (Apple Calendar), others → Google Calendar template.
 * Closable; the choice (added / closed) is remembered per ticket on this device.
 */
export function AddToCalendarPill({ code, event }: { code: string; event: CalEvent | null }) {
  const { t } = usePrefs();
  const [hidden, setHidden] = useState(true);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    setIos(isIOS());
    try {
      const done: string[] = JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]');
      setHidden(done.includes(code));
    } catch {
      setHidden(false);
    }
  }, [code]);

  const remember = () => {
    try {
      const done: string[] = JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]');
      localStorage.setItem(DISMISS_KEY, JSON.stringify([...done.filter((c) => c !== code), code].slice(-30)));
    } catch {}
    setHidden(true);
  };

  if (hidden || !event) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 z-30 flex justify-center px-3" style={{ bottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))' }}>
      <div className="pointer-events-auto panel-in flex w-[60%] min-w-[260px] max-w-sm items-stretch overflow-hidden rounded-2xl shadow-2xl">
        <button
          onClick={() => {
            addToCalendar(event);
            remember();
          }}
          className="btn3d btn3d-primary flex flex-1 items-center justify-center gap-2 rounded-none py-3 text-sm font-black"
        >
          <Ico name="calendar" size={18} /> {t('addToCalendar')}
          <span className="text-[10px] font-bold opacity-70">{ios ? 'iPhone' : 'Google'}</span>
        </button>
        <button
          onClick={remember}
          aria-label={t('close')}
          title={t('close')}
          className="btn3d btn3d-primary flex w-11 items-center justify-center rounded-none border-s border-black/10"
        >
          <Ico name="x" size={16} />
        </button>
      </div>
    </div>
  );
}
