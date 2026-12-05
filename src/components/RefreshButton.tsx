'use client';
import { cx } from '@/lib/format';
import { usePrefs } from './Providers';
import { Ico } from './Icon';
import { usePending } from './ui';
import { clearUpdates, useUpdatesPending } from '@/lib/updates';
import { useEffect, useState } from 'react';
import { useNow } from '@/lib/hooks';
import { alamiConfig } from '@/config/alami.config';

/**
 * Manual refresh with a visible cooldown (config: timing.*LockSeconds).
 * Disabled + spinning the instant it is clicked (before any network latency),
 * ignores repeated clicks until the fetch ends, then shows the cooldown countdown.
 */
export function RefreshButton({
  onClick,
  left,
  label,
  small,
  plain,
  since,
}: {
  onClick: () => unknown;
  left: number;
  /** last successful refresh (ms); the button blinks only 10 minutes after it */
  since?: number;
  label?: string;
  small?: boolean;
  /** simple text-link look (customer screens): no border / background */
  plain?: boolean;
}) {
  const { t } = usePrefs();
  const { pending, run } = usePending();
  const locked = pending || left > 0;
  // manual refresh only (customer, barber, owner): the button starts blinking once 10 minutes
  // have passed since the last refresh; a dot is added when news is known (push / online / day)
  const [mountedAt] = useState(() => Date.now());
  const [clickedAt, setClickedAt] = useState(0);
  useEffect(() => setClickedAt(0), [since]);
  const now = useNow(30_000);
  const last = Math.max(since || 0, clickedAt) || mountedAt;
  const ready = !locked && now - last >= alamiConfig.timing.refreshBlinkAfterMinutes * 60_000;
  const pendingNews = useUpdatesPending() && ready;
  return (
    <button
      type="button"
      onClick={() => {
        if (locked) return;
        run(() => Promise.resolve(onClick()).then((r) => (clearUpdates(), setClickedAt(Date.now()), r)));
      }}
      disabled={locked}
      aria-busy={pending || undefined}
      className={cx(
        'inline-flex items-center gap-1.5 font-bold transition disabled:cursor-not-allowed disabled:opacity-60',
        plain
          ? 'rounded-md px-1 text-brand-700 underline-offset-2 hover:underline disabled:no-underline dark:text-brand-400'
          : cx(
              'rounded-xl border border-zinc-300 bg-white hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800',
              small ? 'px-2.5 py-1 text-xs' : 'px-4 py-2 text-sm',
            ),
        plain && 'text-xs',
        ready && 'refresh-blink',
      )}
      title={ready ? t('updatesReady') : undefined}
    >
      <Ico name="refresh" className={cx(pending && 'animate-spin')} />
      {pending ? t('refreshing') : left > 0 ? t('refreshIn', { s: left }) : label || t('refresh')}
      {pendingNews && <span className="refresh-dot" aria-label={t('updatesReady')} />}
    </button>
  );
}
