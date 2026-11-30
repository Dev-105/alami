'use client';
import { cx } from '@/lib/format';
import { usePrefs } from './Providers';
import { Ico } from './Icon';
import { usePending } from './ui';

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
}: {
  onClick: () => unknown;
  left: number;
  label?: string;
  small?: boolean;
  /** simple text-link look (customer screens): no border / background */
  plain?: boolean;
}) {
  const { t } = usePrefs();
  const { pending, run } = usePending();
  const locked = pending || left > 0;
  return (
    <button
      type="button"
      onClick={() => {
        if (locked) return;
        run(() => Promise.resolve(onClick()));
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
      )}
    >
      <Ico name="refresh" className={cx(pending && 'animate-spin')} />
      {pending ? t('refreshing') : left > 0 ? t('refreshIn', { s: left }) : label || t('refresh')}
    </button>
  );
}
