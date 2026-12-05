'use client';
import { useEffect, useState } from 'react';
import { fmtTime } from '@/lib/time';
import { cx } from '@/lib/format';
import { usePrefs } from './Providers';
import { Ico } from './Icon';
import { RefreshButton } from './RefreshButton';

/**
 * Customer status line with the (simple) refresh control:
 *   "last update 10:42 · refresh"  – or – "latest info fetched (10:42)" right after a refresh.
 * The refresh link keeps the instant-disable, loading and cooldown behaviour.
 */
export function FreshNotice({
  freshAt,
  fetchedAt,
  cooldownLeft,
  onRefresh,
}: {
  freshAt: number;
  fetchedAt: number;
  cooldownLeft: number;
  onRefresh?: () => unknown;
}) {
  const { t } = usePrefs();
  const [showFresh, setShowFresh] = useState(false);

  useEffect(() => {
    if (!freshAt) return;
    setShowFresh(true);
    const id = setTimeout(() => setShowFresh(false), 6000);
    return () => clearTimeout(id);
  }, [freshAt]);

  return (
    <div
      role="status"
      aria-live="polite"
      className={cx(
        'flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-2xl px-3 py-2 text-xs font-bold transition-colors',
        showFresh
          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
          : 'bg-zinc-100 text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400',
      )}
    >
      {fetchedAt > 0 && (
        <span className="inline-flex items-center gap-1.5">
          <Ico name={showFresh ? 'check' : 'history'} size={13} />
          {showFresh ? t('freshFetched', { t: fmtTime(fetchedAt) }) : t('lastUpdated', { t: fmtTime(fetchedAt) })}
        </span>
      )}
      {onRefresh && !showFresh && (
        <>
          {fetchedAt > 0 && <span aria-hidden>·</span>}
          <RefreshButton plain onClick={onRefresh} left={cooldownLeft} since={fetchedAt} />
        </>
      )}
    </div>
  );
}
