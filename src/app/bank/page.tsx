'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePrefs } from '@/components/Providers';
import { alamiConfig } from '@/config/alami.config';
import { apiGet, apiPost } from '@/lib/api';
import { enableLock, isLockOn, lockSupported, shouldLock, touch } from '@/lib/deviceLock';
import { cx } from '@/lib/format';
import { useLiveData, useNow } from '@/lib/hooks';
import { clearSnapshots } from '@/lib/offline';
import { usePush, type PushRole } from '@/lib/push';
import { businessDate } from '@/lib/time';
import { bankError, bankText, type BankKey, type BankLang } from './strings';
import { Amount, BankCtx, Head, Line, MoveRow, Seg, Sheet, dateText, useBank, type Bank, type BankData, type LineName, type Movement } from './kit';
import { CashSheet, Transfer } from './Transfer';
import { Login } from './Login';
import { Settings } from './Settings';

const PUSH: PushRole = { role: 'barber' };
const VIEWS = ['home', 'accounts', 'ops', 'menu', 'transfer', 'alerts'] as const;
type View = (typeof VIEWS)[number];
type Push = ReturnType<typeof usePush>;
type Install = { prompt: () => Promise<unknown> } | null;
const SEEN = 'alami-bank-seen';

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};

/** Screens live in the hash, so the phone's back button goes back inside the bank. */
function useView() {
  const [view, set] = useState<View>('home');
  useEffect(() => {
    const on = () => {
      const h = window.location.hash.slice(1) as View;
      set(VIEWS.includes(h) ? h : 'home');
      window.scrollTo({ top: 0 });
    };
    on();
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return [view, useCallback((v: View) => void (window.location.hash = v), [])] as const;
}

/** Fingerprint lock (optional): asked again after the chosen hours without use. */
function useBankLock() {
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    let last = 0;
    const check = () => document.visibilityState === 'visible' && shouldLock('bank') && setLocked(true);
    const used = () => {
      if (!isLockOn('bank') || shouldLock('bank') || Date.now() - last < 30_000) return;
      last = Date.now();
      touch('bank');
    };
    check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pointerdown', used, { passive: true });
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pointerdown', used);
    };
  }, []);
  return [locked, useCallback(() => setLocked(false), [])] as const;
}

export default function BankPage() {
  const { lang: appLang } = usePrefs();
  const [own, setOwn] = useState<BankLang | null>(null);
  const [theme, setThemeState] = useState<'dark' | 'light'>('dark');
  const [hidden, setHiddenState] = useState(false);
  useEffect(() => {
    const l = read('alami-bank-lang');
    if (l === 'fr' || l === 'ar' || l === 'darja') setOwn(l);
    if (read('alami-bank-theme') === 'light') setThemeState('light');
    setHiddenState(read('alami-hide-balance') === '1');
  }, []);
  const lang = own ?? appLang;
  const ctx = useMemo<Bank>(
    () => ({
      lang,
      theme,
      hidden,
      b: (k, v) => bankText(lang, k, v),
      setLang: (l) => (localStorage.setItem('alami-bank-lang', l), setOwn(l)),
      setTheme: (x) => (localStorage.setItem('alami-bank-theme', x), setThemeState(x)),
      setHidden: (h) => (localStorage.setItem('alami-hide-balance', h ? '1' : '0'), setHiddenState(h)),
    }),
    [lang, theme, hidden],
  );
  return (
    <BankCtx.Provider value={ctx}>
      <div className="bk" data-theme={theme} dir={lang === 'fr' ? 'ltr' : 'rtl'} lang={lang === 'fr' ? 'fr' : 'ar'}>
        <BankApp />
      </div>
    </BankCtx.Provider>
  );
}

function BankApp() {
  const { b } = useBank();
  const { lang: appLang } = usePrefs();
  const live = useLiveData<BankData>('/api/bank', { snapshotKey: 'bank' });
  const d = live.data;
  const reload = live.reload;
  const [view, go] = useView();
  const [needLogin, setNeedLogin] = useState(false);
  const [locked, unlock] = useBankLock();
  const [actions, setActions] = useState(false);
  const [cash, setCash] = useState(false);
  const [install, setInstall] = useState<Install>(null);
  const push = usePush(PUSH, appLang);

  useEffect(() => {
    const h = (e: Event) => {
      e.preventDefault();
      setInstall(e as Event & { prompt: () => Promise<unknown> });
    };
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);
  // money alert received while the bank is open → the new balance appears by itself
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const h = (e: MessageEvent) => {
      if (e.data?.type === 'alami-push' && String(e.data.url ?? '').startsWith('/bank')) reload();
    };
    navigator.serviceWorker.addEventListener('message', h);
    return () => navigator.serviceWorker.removeEventListener('message', h);
  }, [reload]);
  // not signed in, signed out elsewhere, or a new password from the owner → sign-in screen
  useEffect(() => {
    if (live.error?.code === 'UNAUTHORIZED') setNeedLogin(true);
  }, [live.error]);

  async function logout() {
    await apiPost('/api/bank/login', { logout: true }).catch(() => {});
    clearSnapshots();
    go('home');
    setNeedLogin(true);
  }

  if (needLogin || locked)
    return (
      <Login
        locked={locked && !needLogin}
        onDone={() => {
          setNeedLogin(false);
          unlock();
          void reload();
        }}
      />
    );
  if (!d)
    return (
      <div className="grid min-h-dvh place-items-center p-6">
        {live.error && live.error.code !== 'UNAUTHORIZED' ? (
          <div className="bk-err">{b(bankError(live.error))}</div>
        ) : live.offline ? (
          <div className="bk-err">{b('offline')}</div>
        ) : (
          <span className="bk-spin bk-accent" role="status" aria-label={b('refresh')} />
        )}
      </div>
    );

  const canSend = !d.ownerMode && !live.offline && d.balance > 0;
  if (view === 'transfer' && !d.ownerMode)
    return <Transfer data={d} offline={live.offline} onExit={() => go('home')} onHistory={() => go('ops')} onDone={reload} />;

  const act = (f: () => void) => () => {
    setActions(false);
    f();
  };
  const runInstall = install ? () => void install.prompt().finally(() => setInstall(null)) : null;
  const tab = (id: View, icon: LineName, label: BankKey) => (
    <button aria-current={view === id ? 'page' : undefined} onClick={() => go(id)}>
      <Line n={icon} size={26} /> {b(label)}
    </button>
  );

  return (
    <>
      <main className="bk-page">
        {live.offline && <div className="bk-err">{b('offline')}</div>}
        {d.ownerMode && <div className="bk-note">{b('ownerView')}</div>}
        {view === 'accounts' ? (
          <Accounts d={d} />
        ) : view === 'ops' ? (
          <Operations d={d} offline={live.offline} onBack={() => go('home')} />
        ) : view === 'alerts' ? (
          <Alerts d={d} onBack={() => go('home')} />
        ) : view === 'menu' ? (
          <Settings push={push} ownerMode={d.ownerMode} install={runInstall} onLogout={logout} />
        ) : (
          <Home d={d} live={live} push={push} canSend={canSend} go={go} onCash={() => setCash(true)} install={runInstall} />
        )}
      </main>

      <nav className="bk-nav">
        <div>
          {tab('home', 'home', 'home')}
          {tab('accounts', 'wallet', 'accounts')}
          <button className="bk-fab" aria-label={b('what')} onClick={() => setActions(true)}>
            <Line n="swap" size={32} />
          </button>
          {tab('ops', 'list', 'ops')}
          {tab('menu', 'grid', 'menu')}
        </div>
      </nav>

      {actions && (
        <Sheet onClose={() => setActions(false)}>
          <h2 className="bk-h1">{b('what')}</h2>
          <div className="bk-tiles">
            <Tile icon="swap" label="transfer" disabled={!canSend || !d.barbers.length} onClick={act(() => go('transfer'))} />
            <Tile icon="cash" label="cash" disabled={!canSend} onClick={act(() => setCash(true))} />
            <Tile icon="list" label="ops" onClick={act(() => go('ops'))} />
            <Tile icon="gear" label="settings" onClick={act(() => go('menu'))} />
          </div>
        </Sheet>
      )}
      {cash && <CashSheet data={d} offline={live.offline} onClose={() => setCash(false)} onDone={reload} />}
    </>
  );
}

function Tile({ icon, label, disabled, onClick }: { icon: LineName; label: BankKey; disabled?: boolean; onClick: () => void }) {
  const { b } = useBank();
  return (
    <button className="bk-tile" disabled={disabled} onClick={onClick}>
      {b(label)}
      <Line n={icon} size={38} />
    </button>
  );
}

/* ------------------------------------------------------------------ home */
const incoming = (d: BankData) => d.movements.filter((m) => Number(m.amount) > 0);

function Home({
  d,
  live,
  push,
  canSend,
  go,
  onCash,
  install,
}: {
  d: BankData;
  live: { refresh: () => unknown; loading: boolean; fetchedAt: number };
  push: Push;
  canSend: boolean;
  go: (v: View) => void;
  onCash: () => void;
  install: (() => void) | null;
}) {
  const { b, hidden, setHidden } = useBank();
  const now = useNow(30_000);
  const [seen, setSeen] = useState(Infinity);
  useEffect(() => setSeen(Number(read(SEEN)) || 0), []);
  const news = incoming(d).some((m) => new Date(m.created_at).getTime() > seen);
  const blink = live.fetchedAt > 0 && now - live.fetchedAt >= alamiConfig.timing.refreshBlinkAfterMinutes * 60_000;

  return (
    <>
      <header>
        <div className="flex items-center">
          <h1 className="bk-h1 min-w-0 flex-1 truncate">
            {b('welcome')} {d.name}
          </h1>
          <button className={cx('bk-icon', blink && 'refresh-blink')} aria-label={b('refresh')} disabled={live.loading} onClick={() => live.refresh()}>
            <Line n="refresh" size={25} />
          </button>
          <button className="bk-icon" aria-label={b('alerts')} onClick={() => go('alerts')}>
            <Line n="bell" size={28} />
            {news && <span className="bk-dot" />}
          </button>
        </div>
        <div className="flex items-center">
          <span className="text-[1.1rem]">{b('myAccount')}</span>
          <button className="bk-icon" aria-label={b(hidden ? 'show' : 'hide')} aria-pressed={hidden} onClick={() => setHidden(!hidden)}>
            <Line n={hidden ? 'eyeOff' : 'eye'} size={26} />
          </button>
        </div>
      </header>

      <div className="bk-cards no-scrollbar">
        <Account icon="wallet" title={b('main')} sub={`${d.salon} · ${b('chair')} ${d.chair}`} n={d.balance} onClick={() => go('accounts')} />
        {d.savings !== 0 && <Account icon="piggy" title={b('savings')} sub={d.name} n={d.savings} onClick={() => go('accounts')} />}
        {d.due.length > 0 && <Account icon="cash" title={b('due')} sub={b('dueWait')} n={d.due.reduce((a, x) => a + Number(x.amount), 0)} onClick={() => go('accounts')} />}
      </div>
      {d.balance < 0 && <p className="bk-note">{b('negative')}</p>}

      <section className="bk-card px-5 pb-2 pt-5">
        <div className="flex items-center justify-between">
          <h2 className="bk-h2">{b('lastOps')}</h2>
          <button className="bk-accent min-h-11 text-[1.1rem] font-bold" onClick={() => go('ops')}>
            {b('more')}
          </button>
        </div>
        {d.movements.length === 0 && <p className="bk-soft pb-4 pt-2">{b('noOps')}</p>}
        <div className="bk-list">
          {d.movements.slice(0, 3).map((m) => (
            <MoveRow key={m.id} m={m} />
          ))}
        </div>
      </section>

      {!d.ownerMode && (
        <section className="bk-banner">
          <Line n="cash" size={170} className="bk-ghost" />
          <div className="relative">
            <h2 className="text-[1.3rem] font-extrabold">{b('cashTitle')}</h2>
            <p className="mt-1">{b('cashText')}</p>
          </div>
          <button className="bk-pill" disabled={!canSend} onClick={onCash}>
            {b('cashGo')} <Line n="back" size={22} className="bk-flip-rtl" />
          </button>
        </section>
      )}
      <Tips push={push} install={install} ownerMode={d.ownerMode} />
    </>
  );
}

function Account({ icon, title, sub, n, onClick }: { icon: LineName; title: string; sub: string; n: number; onClick: () => void }) {
  return (
    <button className="bk-acct" onClick={onClick}>
      <div className="bk-acct-top">
        <span className="text-[1.35rem] font-semibold">{title}</span>
        <span className="max-w-[70%]">{sub}</span>
        <Line n={icon} size={62} className="bk-ghost" />
      </div>
      <div className="bk-acct-bal">
        <Amount n={n} />
      </div>
    </button>
  );
}

/** Useful one-tap suggestions; each can be dismissed for good. */
function Tips({ push, install, ownerMode }: { push: Push; install: (() => void) | null; ownerMode: boolean }) {
  const { b } = useBank();
  const [gone, setGone] = useState<string[] | null>(null);
  const [canLock, setCanLock] = useState(false);
  useEffect(() => {
    setGone((read('alami-bank-tips') ?? '').split(',').filter(Boolean));
    void lockSupported().then((ok) => setCanLock(ok && !isLockOn('bank')));
  }, []);
  if (!gone || ownerMode) return null;
  const hide = (id: string) => {
    const next = [...gone, id];
    localStorage.setItem('alami-bank-tips', next.join(','));
    setGone(next);
  };
  const lockNow = async () => {
    if ((await enableLock('bank', alamiConfig.deviceLock.defaultIdleHours)) === 'ok') setCanLock(false);
  };
  const tips = [
    { id: 'push', text: 'tipNotify' as const, on: !push.on && (push.status === 'default' || push.status === 'granted'), run: () => void push.enable() },
    { id: 'lock', text: 'tipLock' as const, on: canLock, run: () => void lockNow() },
    { id: 'install', text: 'tipInstall' as const, on: !!install, run: () => install?.() },
  ].filter((x) => x.on && !gone.includes(x.id));
  if (!tips.length) return null;
  return (
    <section className="grid grid-cols-1 gap-4">
      <h2 className="bk-h2">{b('forYou')}</h2>
      <div className="bk-tips no-scrollbar">
        {tips.map((x) => (
          <div key={x.id} className="bk-tip">
            <button onClick={x.run}>{b(x.text)}</button>
            <button className="bk-tip-x" aria-label={b('close')} onClick={() => hide(x.id)}>
              <Line n="x" />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ accounts, operations, alerts */
function Accounts({ d }: { d: BankData }) {
  const { b } = useBank();
  const [p, setP] = useState<'week' | 'month'>(d.payoutMode === 'monthly' ? 'month' : 'week');
  return (
    <>
      <h1 className="bk-h1">{b('accounts')}</h1>
      <div className="bk-card bk-list px-5">
        <AccountRow icon="wallet" label={b('main')} n={d.balance} />
        <AccountRow icon="piggy" label={b('savings')} n={d.savings} />
        {d.due.map((x) => (
          <AccountRow key={x.id} icon="cash" label={b('due')} sub={b('dueWait')} n={Number(x.amount)} />
        ))}
      </div>
      <p className="bk-note">
        {b(d.payoutMode === 'monthly' ? 'paidMonthly' : d.payoutMode === 'weekly' ? 'paidWeekly' : 'paidDaily')} · {b('keeps')}
      </p>
      <Seg value={p} onChange={setP} items={[['week', b('week')], ['month', b('month')]]} />
      <div className="grid grid-cols-2 gap-3">
        {(['in', 'out'] as const).map((k) => (
          <div key={k} className="bk-card grid gap-3 p-5">
            <span className={cx('bk-arrow', k === 'in' && 'bk-arrow-in')}>
              <Line n={k} size={20} />
            </span>
            <span className="bk-soft font-semibold">{b(k)}</span>
            <Amount n={Number(d.totals[`${p}${k === 'in' ? 'In' : 'Out'}`])} className="text-[1.6rem]" />
          </div>
        ))}
      </div>
    </>
  );
}

function AccountRow({ icon, label, sub, n }: { icon: LineName; label: string; sub?: string; n: number }) {
  return (
    <div className="bk-row">
      <span className="bk-ava">
        <Line n={icon} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-bold">{label}</span>
        {sub && <span className="bk-soft block text-sm">{sub}</span>}
      </span>
      <Amount n={n} className="text-[1.3rem]" />
    </div>
  );
}

function ByDay({ rows }: { rows: Movement[] }) {
  const { b, lang } = useBank();
  const days: { date: string; rows: Movement[] }[] = [];
  for (const m of rows) {
    const date = businessDate(new Date(m.created_at));
    if (days[days.length - 1]?.date !== date) days.push({ date, rows: [] });
    days[days.length - 1].rows.push(m);
  }
  return (
    <>
      {days.map((g) => (
        <section key={g.date} className="grid grid-cols-1 gap-2">
          <h2 className="bk-soft font-bold">{dateText(g.date, lang, b)}</h2>
          <div className="bk-card bk-list px-5">
            {g.rows.map((m) => (
              <MoveRow key={m.id} m={m} />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function Operations({ d, offline, onBack }: { d: BankData; offline: boolean; onBack: () => void }) {
  const { b } = useBank();
  const [f, setF] = useState<'all' | 'in' | 'out' | 'move'>('all');
  const [older, setOlder] = useState<{ rows: Movement[]; more: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<BankKey | null>(null);
  useEffect(() => setOlder(null), [d]);
  const rows = [...d.movements, ...(older?.rows ?? [])];
  const shown = rows.filter((m) => (f === 'all' ? true : f === 'move' ? /^transfer_|handover/.test(m.type) : f === 'in' ? Number(m.amount) > 0 : Number(m.amount) < 0));

  async function loadOlder() {
    setBusy(true);
    setErr(null);
    try {
      const r = await apiGet<{ movements: Movement[]; more: boolean }>(`/api/bank?before=${encodeURIComponent(rows[rows.length - 1].created_at)}`);
      setOlder({ rows: [...(older?.rows ?? []), ...r.movements], more: r.more });
    } catch (e) {
      setErr(bankError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Head title={b('ops')} onBack={onBack} />
      <Seg value={f} onChange={setF} items={[['all', b('fAll')], ['in', b('in')], ['out', b('out')], ['move', b('fMove')]]} />
      {shown.length === 0 && <p className="bk-note bk-soft">{b('noOps')}</p>}
      <ByDay rows={shown} />
      {err && <div className="bk-err">{b(err)}</div>}
      {rows.length > 0 && (older ? older.more : d.more) && (
        <button className="bk-cta bk-cta-2" disabled={busy || offline} onClick={loadOlder}>
          {busy ? <span className="bk-spin" /> : b('older')}
        </button>
      )}
    </>
  );
}

/** The money that came in lately (opening this screen clears the dot on the bell). */
function Alerts({ d, onBack }: { d: BankData; onBack: () => void }) {
  const { b } = useBank();
  useEffect(() => localStorage.setItem(SEEN, String(Date.now())), []);
  const rows = incoming(d).slice(0, 15);
  return (
    <>
      <Head title={b('alerts')} onBack={onBack} />
      {rows.length ? <ByDay rows={rows} /> : <p className="bk-note bk-soft">{b('noAlerts')}</p>}
    </>
  );
}
