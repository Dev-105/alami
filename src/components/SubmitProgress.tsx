'use client';
import { useEffect, useState } from 'react';
import { usePrefs } from './Providers';
import { Ico } from './Icon';
import { cx } from '@/lib/format';
import type { I18nKey } from '@/config/i18n';

/**
 * Silent, reassuring progress while a turn / booking is being sent (no sound, no voice).
 * The bar moves steadily toward ~90 % through short steps while the server works, jumps to
 * 100 % on success, and after a few seconds says it is taking a little longer. On failure it
 * shows the reason with «عاود جرب» (retry) and «رجوع» (back to the form).
 */
export type SubmitPhase = 'idle' | 'sending' | 'done' | 'error';

const STEPS: I18nKey[] = ['progressCheck', 'progressReserve', 'progressTicket'];
const SLOW_MS = 7000;

export function SubmitProgress({
  phase,
  error,
  booking,
  onRetry,
  onBack,
}: {
  phase: SubmitPhase;
  error?: string | null;
  booking?: boolean;
  onRetry: () => void;
  onBack: () => void;
}) {
  const { t } = usePrefs();
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (phase !== 'sending') return;
    setElapsed(0);
    const start = Date.now();
    const id = setInterval(() => setElapsed(Date.now() - start), 120);
    return () => clearInterval(id);
  }, [phase]);

  if (phase === 'idle') return null;

  // eases toward 90 % (never "stuck" at a fixed value, never 100 % before the answer)
  const pct = phase === 'done' ? 100 : phase === 'error' ? Math.max(18, Math.min(90, 90 * (1 - Math.exp(-elapsed / 2200)))) : 8 + 82 * (1 - Math.exp(-elapsed / 2200));
  const step = phase === 'done' ? STEPS.length : Math.min(STEPS.length - 1, Math.floor(elapsed / 900));
  const slow = phase === 'sending' && elapsed > SLOW_MS;

  return (
    <div className={cx('submit-progress anim-in', phase === 'error' && 'submit-progress-error')} role="status" aria-live="polite">
      <div className="flex items-center justify-between gap-2 text-sm font-black">
        <span>
          {phase === 'done' ? (
            <>
              <Ico name="check" /> {booking ? t('progressDoneBooking') : t('progressDone')}
            </>
          ) : phase === 'error' ? (
            <>
              <Ico name="warning" /> {t('progressFailed')}
            </>
          ) : (
            t(STEPS[step])
          )}
        </span>
        <span className="num text-xs opacity-80">{Math.round(pct)}%</span>
      </div>

      <div className="submit-track mt-2" aria-hidden>
        <div className={cx('submit-fill', phase === 'sending' && 'submit-fill-live')} style={{ width: `${pct}%` }} />
      </div>

      {/* the three short steps, ticked as they pass */}
      <ol className="mt-2 grid grid-cols-3 gap-1.5 text-[11px] font-bold">
        {STEPS.map((k, i) => {
          const ok = phase === 'done' || i < step;
          const now = phase === 'sending' && i === step;
          return (
            <li key={k} className={cx('submit-step', ok && 'submit-step-ok', now && 'submit-step-now')}>
              <Ico name={ok ? 'check' : now ? 'hourglass' : 'minus'} size={10} /> {t(k)}
            </li>
          );
        })}
      </ol>

      {slow && <p className="mt-2 text-xs font-bold opacity-90">{t('progressSlow')}</p>}

      {phase === 'error' && (
        <div className="mt-3 space-y-2">
          {error && <p className="text-xs font-bold">{error}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={onRetry} className="btn3d btn3d-primary inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-black">
              <Ico name="refresh" size={14} /> {t('retry')}
            </button>
            <button type="button" onClick={onBack} className="btn3d btn3d-soft inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-bold">
              <Ico name="back" size={14} /> {t('back')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
