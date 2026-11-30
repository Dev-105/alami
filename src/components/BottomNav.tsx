'use client';
import { useEffect, useState } from 'react';
import { cx } from '@/lib/format';
import { Icon3D, type IconName, type Tone } from './Icon';

export interface NavItem<T extends string> {
  id: T;
  icon: IconName;
  tone: Tone;
  label: string;
  /** small count bubble (e.g. waiting clients) */
  badge?: number;
}

/**
 * Fixed bottom navigation with 3D icon tiles (barber + owner views).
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
                'relative flex min-w-0 flex-col items-center gap-1 px-0.5 py-2 text-[10px] font-bold transition sm:text-[11px]',
                active ? 'text-zinc-900 dark:text-white' : 'text-zinc-500 opacity-70 hover:opacity-100',
              )}
            >
              <Icon3D name={x.icon} tone={active ? x.tone : 'zinc'} size="sm" className={cx('transition-transform', active && 'scale-110')} />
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
