'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Icon3D } from './Icon';
import { playSound } from '@/lib/sounds';
import { startFlames } from '@/lib/flames';
import { markUpdates, watchForUpdates } from '@/lib/updates';
import { alamiConfig, type Lang, type Theme } from '@/config/alami.config';
import { translate, type I18nKey, errorKeys } from '@/config/i18n';
import { ApiError } from '@/lib/api';

// ---- tiny external store for persisted prefs (SSR-safe via server snapshot)
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  const onStorage = () => cb();
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', onStorage);
  };
};
const emit = () => listeners.forEach((l) => l());

function readLang(): Lang {
  try {
    const v = localStorage.getItem(alamiConfig.storageKeys.lang);
    return v === 'ar' || v === 'darja' ? v : alamiConfig.ui.defaultLang;
  } catch {
    return alamiConfig.ui.defaultLang;
  }
}
function readTheme(): Theme {
  try {
    const v = localStorage.getItem(alamiConfig.storageKeys.theme);
    return v === 'light' || v === 'dark' ? v : alamiConfig.ui.defaultTheme;
  } catch {
    return alamiConfig.ui.defaultTheme;
  }
}

interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'err' | 'info';
}

interface PrefsCtx {
  lang: Lang;
  theme: Theme;
  setLang: (l: Lang) => void;
  setTheme: (t: Theme) => void;
  t: (key: I18nKey, vars?: Record<string, string | number>) => string;
  /** Translate an API error into a user message. */
  errText: (e: unknown) => string;
  toast: (text: string, kind?: Toast['kind']) => void;
  /** Centered confirmation dialog (replaces window.confirm). Resolves true on confirm. */
  ask: (opts: AskOptions) => Promise<boolean>;
}

export interface AskOptions {
  message: string;
  title?: string;
  confirmLabel?: string;
  danger?: boolean;
}

const Ctx = createContext<PrefsCtx | null>(null);

export function Providers({ children }: { children: React.ReactNode }) {
  const lang = useSyncExternalStore(subscribe, readLang, () => alamiConfig.ui.defaultLang);
  const theme = useSyncExternalStore(subscribe, readTheme, () => alamiConfig.ui.defaultTheme);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dialog, setDialog] = useState<(AskOptions & { resolve: (v: boolean) => void }) | null>(null);

  const ask = useCallback(
    (opts: AskOptions) =>
      new Promise<boolean>((resolve) => {
        setDialog({ ...opts, resolve });
      }),
    [],
  );
  const answer = (v: boolean) => {
    dialog?.resolve(v);
    setDialog(null);
  };

  const setLang = useCallback((l: Lang) => {
    localStorage.setItem(alamiConfig.storageKeys.lang, l);
    document.documentElement.setAttribute('data-lang', l);
    emit();
  }, []);

  const setTheme = useCallback((th: Theme) => {
    localStorage.setItem(alamiConfig.storageKeys.theme, th);
    document.documentElement.classList.toggle('dark', th === 'dark');
    emit();
  }, []);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x, { id, text, kind }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), 3500);
  }, []);

  // Real particle fire around every game-winner card on any page (one shared loop)
  useEffect(() => startFlames(), []);
  useEffect(() => watchForUpdates(), []);

  // Push mirrored by the service worker → in-app toast in open tabs (one per event key)
  // + cash / discount sound for money movements (plays only where staff sounds are enabled).
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const seen = new Set<string>();
    const onMsg = (e: MessageEvent) => {
      const m = e.data as { type?: string; title?: string; body?: string; key?: string; kind?: 'credit' | 'debit' };
      if (m?.type !== 'alami-push' || !m.title) return;
      if (m.key) {
        if (seen.has(m.key)) return;
        seen.add(m.key);
      }
      toast(m.body ? `${m.title} — ${m.body}` : m.title, 'info');
      markUpdates(); // something changed → the refresh button blinks (no automatic fetch)
      if (m.kind) void playSound(m.kind === 'credit' ? 'cash' : 'discount');
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, [toast]);

  const value = useMemo<PrefsCtx>(() => {
    const t = (key: I18nKey, vars?: Record<string, string | number>) => translate(lang, key, vars);
    const errText = (e: unknown) => {
      if (e instanceof ApiError) {
        if (e.code === 'OFFLINE') return t('noInternet');
        const k = errorKeys[e.code];
        if (k) return t(k);
        return `${t('error')} (${e.code})`;
      }
      return t('error');
    };
    return { lang, theme, setLang, setTheme, t, errText, toast, ask };
  }, [lang, theme, setLang, setTheme, toast, ask]);

  return (
    <Ctx.Provider value={value}>
      {children}
      {dialog && <ConfirmDialog {...dialog} lang={lang} onAnswer={answer} />}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-4">
        {toasts.map((x) => (
          <div
            key={x.id}
            className={
              'pointer-events-auto max-w-md rounded-xl px-4 py-2.5 text-sm font-semibold shadow-lg ' +
              (x.kind === 'err'
                ? 'bg-red-600 text-white'
                : x.kind === 'info'
                  ? 'bg-zinc-800 text-white dark:bg-zinc-200 dark:text-zinc-900'
                  : 'bg-emerald-600 text-white')
            }
          >
            {x.text}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

function ConfirmDialog({
  title,
  message,
  confirmLabel,
  danger,
  lang,
  onAnswer,
}: AskOptions & { lang: Lang; onAnswer: (v: boolean) => void }) {
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    okRef.current?.focus();
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onAnswer(false);
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onAnswer]);
  return (
    <div className="modal-in fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={() => onAnswer(false)}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="alami-confirm-title"
        className="panel-in w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-2xl dark:bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex justify-center">
          <Icon3D name={danger ? 'warning' : 'info'} tone={danger ? 'red' : 'amber'} size="lg" />
        </div>
        <h2 id="alami-confirm-title" className="text-lg font-black">
          {title || translate(lang, 'confirmTitle')}
        </h2>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">{message}</p>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button ref={okRef} onClick={() => onAnswer(true)} className={"btn3d rounded-xl py-2.5 font-bold " + (danger ? 'btn3d-danger' : 'btn3d-primary')}>
            {confirmLabel || translate(lang, 'confirm')}
          </button>
          <button onClick={() => onAnswer(false)} className="btn3d btn3d-soft rounded-xl py-2.5 font-bold">
            {translate(lang, 'cancel')}
          </button>
        </div>
      </div>
    </div>
  );
}

export function usePrefs(): PrefsCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('usePrefs outside Providers');
  return c;
}
