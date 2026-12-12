'use client';
import { useEffect, useState } from 'react';
import { cx } from '@/lib/format';
import { Ico, type IconName, type Tone } from './Icon';

export interface NavItem<T extends string> {
  id: T;
  icon: IconName;
  tone: Tone;
  label: string;
  /** small count bubble (e.g. waiting clients) */
  badge?: number;
}

/**
 * Fixed bottom navigation (barber + owner views).
 * Fits up to ~7 items on a phone; on wide screens it is centered and capped.
 */
export function BottomNav<T extends string>({ items, value, onChange }: { items: NavItem<T>[]; value: T; onChange: (v: T) => void }) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/90">
      <div className="mx-auto grid max-w-3xl" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((x) => {
          const active = value === x.id;
          return (
            <button
              key={x.id}
              onClick={() => onChange(x.id)}
              aria-current={active ? 'page' : undefined}
              className={cx(
                'relative flex min-h-[72px] min-w-0 flex-col items-center justify-center gap-1 px-0.5 py-2 font-bold transition',
                items.length > 5 ? 'text-[10px] sm:text-xs' : 'text-xs sm:text-sm',
                active ? 'text-zinc-950 dark:text-white' : 'text-zinc-500',
              )}
            >
              <span className={cx('grid h-9 place-items-center rounded-full transition-colors', items.length > 5 ? 'w-11' : 'w-14', active && 'bg-brand-500 text-zinc-950')}>
                <Ico name={x.icon} size={20} />
              </span>
              <span className="w-full truncate text-center">{x.label}</span>
              {!!x.badge && (
                <span className="num absolute end-1/2 top-1 me-[-22px] min-w-[18px] rounded-full bg-red-500 px-1 text-[10px] font-black leading-[18px] text-white">
                  {x.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/** Tab state mirrored in the URL hash (#section) so reloads / back keep the view. */
export function useHashTab<T extends string>(ids: readonly T[], initial: T) {
  const [tab, setTabState] = useState<T>(initial);
  useEffect(() => {
    const read = () => {
      const h = location.hash.slice(1) as T;
      if (ids.includes(h)) setTabState(h);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setTab = (x: T) => {
    setTabState(x);
    history.replaceState(null, '', `#${x}`);
    window.scrollTo({ top: 0 });
  };
  return [tab, setTab] as const;
}
