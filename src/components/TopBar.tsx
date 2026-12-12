'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { alamiConfig } from '@/config/alami.config';
import { cx } from '@/lib/format';
import { usePrefs } from './Providers';
import { BrandMark } from './Brand';
import { Ico } from './Icon';
import { ActionButton } from './ui';
import { NotificationSetting } from './Notifications';
import type { PushRole } from '@/lib/push';
import type { LockScope } from '@/lib/deviceLock';
import { DeviceLockSetting } from './DeviceLock';

interface BIPEvent extends Event {
  prompt: () => Promise<void>;
}

/**
 * Clean header: brand + title + optional actions; theme, language, install and
 * logout live in the Settings menu (gear).
 */
export function TopBar({ title, children, onLogout, push, lockScope }: { title?: string; children?: React.ReactNode; onLogout?: () => unknown; push?: PushRole; lockScope?: LockScope }) {
  const { lang, setLang, theme, setTheme, t } = usePrefs();
  const [installEvt, setInstallEvt] = useState<BIPEvent | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const h = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e as BIPEvent);
    };
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const seg = (active: boolean) =>
    cx('flex-1 rounded-lg px-2 py-1.5 text-xs font-bold transition', active ? 'btn3d-soft-active' : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100');

  return (
    <header className="app-header sticky top-0 z-30 border-b border-zinc-200 bg-zinc-50/85 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/85">
      <div className="mx-auto flex max-w-5xl items-center gap-2 px-4 py-3">
        <Link href="/" className="flex shrink-0 items-center gap-2">
          <BrandMark className="w-10" />
          <span className="text-lg font-black leading-none">
            {alamiConfig.brand.nameAr}
            <span className="ms-1 text-xs font-bold text-brand-600 dark:text-brand-400">{alamiConfig.brand.name}</span>
          </span>
        </Link>
        {title && <span className="min-w-0 truncate text-sm font-semibold text-zinc-500">· {title}</span>}
        <div className="ms-auto flex shrink-0 items-center gap-1.5">
          {children}
          <div className="relative" ref={ref}>
            <button
              onClick={() => setOpen((o) => !o)}
              className="btn3d btn3d-soft flex h-11 w-11 items-center justify-center rounded-xl"
              aria-label={t('settings')}
              aria-expanded={open}
            >
              <Ico name="gear" size={17} className={cx('transition-transform', open && 'rotate-90')} />
            </button>
            {open && (
              <div className="absolute end-0 top-11 z-40 w-64 space-y-3 rounded-2xl border border-zinc-200 bg-white p-3 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex items-center gap-2 text-sm font-extrabold">
                  <Ico name="gear" /> {t('settings')}
                </div>
                <div>
                  <div className="mb-1 flex items-center gap-1.5 text-xs font-bold text-zinc-500">
                    <Ico name={theme === 'dark' ? 'moon' : 'sun'} size={12} /> {t('theme')}
                  </div>
                  <div className="flex gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800">
                    <button className={seg(theme === 'dark')} onClick={() => setTheme('dark')}>
                      <Ico name="moon" size={12} /> {t('themeDark')}
                    </button>
                    <button className={seg(theme === 'light')} onClick={() => setTheme('light')}>
                      <Ico name="sun" size={12} /> {t('themeLight')}
                    </button>
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex items-center gap-1.5 text-xs font-bold text-zinc-500">
                    <Ico name="language" size={12} /> {t('language')}
                  </div>
                  <div className="flex gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800">
                    <button className={seg(lang === 'darja')} onClick={() => setLang('darja')}>
                      {t('langDarja')}
                    </button>
                    <button className={seg(lang === 'ar')} onClick={() => setLang('ar')}>
                      {t('langAr')}
                    </button>
                  </div>
                </div>
                {push && <NotificationSetting target={push} />}
                {lockScope && <DeviceLockSetting scope={lockScope} />}
                {installEvt && (
                  <button
                    onClick={() => installEvt.prompt().finally(() => setInstallEvt(null))}
                    className="btn3d btn3d-primary flex w-full items-center justify-center gap-2 rounded-xl py-2 text-sm font-bold"
                  >
                    <Ico name="download" /> {t('install')}
                  </button>
                )}
                {onLogout && (
                  <ActionButton
                    onClick={() => onLogout()}
                    className="btn3d btn3d-danger flex w-full items-center justify-center gap-2 rounded-xl py-2 text-sm font-bold"
                  >
                    <Ico name="logout" /> {t('logout')}
                  </ActionButton>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
