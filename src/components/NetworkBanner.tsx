'use client';
import { fmtTime } from '@/lib/time';
import { useOutboxCount } from '@/lib/hooks';
import { usePrefs } from './Providers';
import { RefreshButton } from './RefreshButton';
import { Ico, Icon3D } from './Icon';

/**
 * variant "client": big, clear "No Internet" card with retry + 20s cooldown.
 * variant "staff": compact bar telling the barber/owner that cached data is shown
 *                  and how many actions are waiting to sync.
 */
export function NetworkBanner({
  offline,
  fromCache,
  onRetry,
  cooldownLeft,
  variant,
}: {
  offline: boolean;
  fromCache?: number | null;
  onRetry: () => void;
  cooldownLeft: number;
  variant: 'client' | 'staff';
}) {
  const { t } = usePrefs();
  const pending = useOutboxCount();

  if (variant === 'staff') {
    if (!offline && !pending) return null;
    return (
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-400/50 bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
        <Ico name="offline" size={18} />
        {offline && <span>{fromCache ? t('offlineCached', { t: fmtTime(fromCache) }) : t('noInternet')}</span>}
        {pending > 0 && <span className="chip bg-amber-500 text-zinc-950">{t('queuedActions', { n: pending })}</span>}
        {offline && (
          <span className="ms-auto">
            <RefreshButton onClick={onRetry} left={cooldownLeft} small />
          </span>
        )}
      </div>
    );
  }

  if (!offline) return null;
  return (
    <div role="alert" className="mb-4 rounded-3xl border-2 border-red-500/60 bg-red-50 p-5 text-center dark:bg-red-500/10">
      <div className="flex justify-center"><Icon3D name="offline" tone="red" size="xl" /></div>
      <div className="mt-2 text-xl font-black text-red-700 dark:text-red-300">{t('noInternet')}</div>
      <p className="mt-1 text-sm text-red-700/80 dark:text-red-200/80">{t('noInternetHint')}</p>
      <div className="mt-4 flex justify-center">
        <RefreshButton onClick={onRetry} left={cooldownLeft} label={t('retry')} />
      </div>
    </div>
  );
}
