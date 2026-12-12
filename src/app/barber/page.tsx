'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { TopBar } from '@/components/TopBar';
import { usePrefs } from '@/components/Providers';
import { NetworkBanner } from '@/components/NetworkBanner';
import { RefreshButton } from '@/components/RefreshButton';
import { QueueTimeline } from '@/components/QueueTimeline';
import { ServicePicker, selectionSummary, type OfferWithFlag } from '@/components/ServicePicker';
import { ActionButton, Badge, Button, Card, Field, Fold, Input, Modal, Select, Spinner, Stat, Toggle } from '@/components/ui';
import { useLiveData, useNow } from '@/lib/hooks';
import { apiPost, apiPostQueued, ApiError, isQueued } from '@/lib/api';
import { clearSnapshots } from '@/lib/offline';
import { fmtTime, businessDate as localDate, addDays } from '@/lib/time';
import { cx, money, sum } from '@/lib/format';
import { dayNames, errorKeys, type I18nKey } from '@/config/i18n';
import { alamiConfig } from '@/config/alami.config';
import type { Barber, ChairStatus, DayOff, PublicBarberDay, QueueTicket, ScheduleRule, ServiceBubble, ShopExpense } from '@/lib/types';
import { Ico, Icon3D, serviceIcon, type IconName, type Tone } from '@/components/Icon';
import { BARBER_TOKEN_KEY } from '@/components/ClientLock';
import { AutoClosedCard, ShiftCard, type AutoClosed, type ShiftInfo } from '@/components/barber/Shift';
import { HoursCard } from '@/components/barber/Hours';
import { BottomNav, useHashTab } from '@/components/BottomNav';
import { NotifyPrompt } from '@/components/Notifications';
import { DeviceLockGate } from '@/components/DeviceLock';
import { playSound, soundForMovement, useStaffSounds } from '@/lib/sounds';
import type { PushRole } from '@/lib/push';
import { exitWorkMode, forgetBarber } from '@/lib/workMode';
import { RewardBadge, TomorrowCard, WhatsAppButton, type TomorrowData } from '@/components/barber/Extras';
import { prizeMath } from '@/lib/prize';
import { DayIndicator, LiveStatusBadge } from '@/components/LiveStatus';
import { markStaffDevice } from '@/lib/staffAccess';
import { CreditsCard, ProductsWallet, type CreditItem, type ProductMoveItem } from '@/components/Money';

const BARBER_PUSH: PushRole = { role: 'barber' };
const HIDE_BALANCE_KEY = 'alami-hide-balance';

/** What the barber sees per service: one payout amount, no split / bonus / tip details. */
interface BarberTx {
  id: string;
  client_name: string | null;
  description: string | null;
  expected_price: number;
  final_price: number;
  payout: number;
  discrepancy_type: 'none' | 'decrease' | 'increase';
  discrepancy_reason: string | null;
  created_at: string;
}
interface LedgerRow {
  id: string;
  type: string;
  amount: number;
  balance_after: number;
  reason: string | null;
  business_date: string;
}

interface MeData {
  serverNow: number;
  /** The owner working as this barber (owner work mode). */
  ownerMode?: boolean;
  features?: { points: boolean };
  attendance?: ShiftInfo | null;
  autoClosed?: AutoClosed[];
  graceMinutes: number;
  barber: Omit<Barber, 'commission_rate'>;
  branch: { id: string; name: string; slug: string; open_time: string; close_time: string };
  day: PublicBarberDay;
  tickets: QueueTicket[];
  names: Record<string, string>;
  rules: ScheduleRule[];
  daysOff: DayOff[];
  dayOff: DayOff | null;
  intakeCutoff: number;
  closingAlert: boolean;
  queueEndsAt: number;
  services: ServiceBubble[];
  offers: OfferWithFlag[];
  transactions: BarberTx[];
  expenses: ShopExpense[];
  ledger: LedgerRow[];
  /** migration 013 */
  credits?: CreditItem[];
  products?: { balance: number; moves: ProductMoveItem[] } | null;
  serveBlock: { call: string | null; walkin: string | null };
  graceOptions?: number[];
  /** earned since 08:00 (null before migration 016) */
  counter?: { since: number; amount: number; mode: 'daily' | 'weekly' | 'monthly' } | null;
  headId: string | null;
  /** after-hours requests waiting for approval */
  requests?: QueueTicket[];
  /** tomorrow's ordered customers */
  tomorrow?: TomorrowData;
}

const TAB_IDS = ['queue', 'tomorrow', 'schedule', 'expenses'] as const;
type Tab = (typeof TAB_IDS)[number];
const TABS: { id: Tab; icon: IconName; tone: Tone; label: I18nKey }[] = [
  { id: 'queue', icon: 'people', tone: 'amber', label: 'tabQueue' },
  { id: 'tomorrow', icon: 'calendar', tone: 'violet', label: 'tabTomorrow' },
  { id: 'schedule', icon: 'clock', tone: 'sky', label: 'tabSchedule' },
  { id: 'expenses', icon: 'cart', tone: 'violet', label: 'tabExpenses' },
];

const labelKey: Record<string, I18nKey> = {
  morning: 'lblMorning',
  lunch: 'lblLunch',
  evening: 'lblEvening',
  custom: 'lblCustom',
  away: 'lblAway',
};
const catKey: Record<string, I18nKey> = {
  supplies: 'catSupplies',
  drinks: 'catDrinks',
  cleaning: 'catCleaning',
  equipment: 'catEquipment',
  rent: 'catRent',
  water: 'catWater',
  electricity: 'catElectricity',
  internet: 'catInternet',
  loyalty: 'catLoyalty',
  other: 'catOther',
};
export default function BarberDashboard() {
  const router = useRouter();
  const { t, lang, errText, toast, ask } = usePrefs();
  const live = useLiveData<MeData>('/api/barber/me', {
    snapshotKey: 'barber-me',
  });
  useEffect(() => {
    if (live.data) markStaffDevice('barber'); // signed in on this device → home keeps a way back
  }, [live.data]);
  const d = live.data;
  const now = useNow(15_000);
  const [tab, setTab] = useHashTab<Tab>(TAB_IDS, 'queue');
  // Amounts can be hidden when a customer is looking (remembered on this phone).
  const [hideBalance, setHideBalance] = useState(false);
  useEffect(() => setHideBalance(localStorage.getItem(HIDE_BALANCE_KEY) === '1'), []);
  const toggleHide = () => {
    localStorage.setItem(HIDE_BALANCE_KEY, hideBalance ? '0' : '1');
    setHideBalance(!hideBalance);
  };
  const mask = (s: string) => (hideBalance ? '•••• DH' : s);
  const inflight = useRef(new Set<string>());

  const [walkInOpen, setWalkInOpen] = useState(false);
  const [completeT, setCompleteT] = useState<QueueTicket | null>(null);
  const [qrT, setQrT] = useState<{ code: string; number: number; name: string } | null>(null);
  const [editTx, setEditTx] = useState<BarberTx | null>(null);
  const [breakOpen, setBreakOpen] = useState<null | 'break' | 'away'>(null);
  const [dayOffOpen, setDayOffOpen] = useState(false);
  const [dayOffEdit, setDayOffEdit] = useState<DayOff | null>(null);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [salonQrOpen, setSalonQrOpen] = useState(false);
  const [bookOpen, setBookOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);

  // Session expired / installed app without cookie → silent re-login with the QR token.
  useEffect(() => {
    if (live.error?.code !== 'UNAUTHORIZED') return;
    const token = localStorage.getItem(BARBER_TOKEN_KEY);
    if (!token) {
      router.replace('/barber/login');
      return;
    }
    apiPost('/api/barber/qr-login', { token })
      .then(() => live.reload())
      .catch(() => {
        localStorage.removeItem(BARBER_TOKEN_KEY);
        router.replace('/barber/login');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live.error, router]);

  /** Run an action. `queueable` actions are stored offline and synced later. */
  async function act(body: Record<string, unknown>, opts: { queueable?: boolean; okMsg?: string } = {}) {
    // Same action already running → ignore (no double submit from double taps / two buttons).
    const key = JSON.stringify(body);
    if (inflight.current.has(key)) throw new Error('DUPLICATE');
    inflight.current.add(key);
    setBusy(true);
    try {
      const r = opts.queueable ? await apiPostQueued('/api/barber/action', body) : await apiPost('/api/barber/action', body);
      if (isQueued(r)) toast(t('queuedOk'), 'info');
      else toast(opts.okMsg ?? t('done'));
      await live.reload();
      return r;
    } catch (e) {
      toast(errText(e), 'err');
      if (e instanceof ApiError && e.code === 'UNAUTHORIZED') live.reload();
      throw e;
    } finally {
      inflight.current.delete(key);
      setBusy(inflight.current.size > 0);
    }
  }
  const tryAct = (body: Record<string, unknown>, opts?: { queueable?: boolean; okMsg?: string }) => act(body, opts).catch(() => null);

  /** Owner work mode → back to the owner dashboard (optionally to pick another barber). */
  async function backToOwner(pick = false) {
    await exitWorkMode().catch(() => {});
    if (pick) forgetBarber();
    router.replace(pick ? '/admin?pickBarber=1' : '/admin');
  }

  async function logout() {
    if (d?.ownerMode) {
      // the owner's settings menu: log the owner out completely
      await apiPost('/api/admin/login', { logout: true }).catch(() => {});
      clearSnapshots();
      router.replace('/admin/login');
      return;
    }
    await apiPost('/api/barber/login', { logout: true }).catch(() => {});
    localStorage.removeItem(BARBER_TOKEN_KEY);
    clearSnapshots();
    router.replace('/barber/login');
  }

  const ordered = useMemo(() => {
    if (!d) return [];
    return d.day.queue.map((q) => ({ q, t: d.tickets.find((x) => x.id === q.id)! })).filter((x) => x.t);
  }, [d]);

  // When the called client's grace runs out, reload once so the expired ticket leaves the queue
  // (event-driven, not polling: one request per expiry).
  const calledEnd = useMemo(() => {
    const c = d?.tickets.find((x) => x.status === 'called' && x.called_at);
    return c && d ? new Date(c.called_at!).getTime() + (c.grace_minutes ?? d.graceMinutes) * 60_000 : 0;
  }, [d]);
  const expiryHandled = useRef(0);
  const reloadLive = live.reload;
  useEffect(() => {
    if (!calledEnd || expiryHandled.current === calledEnd) return;
    const id = setTimeout(() => {
      expiryHandled.current = calledEnd;
      reloadLive();
    }, Math.max(calledEnd - Date.now() + 2000, 1500));
    return () => clearTimeout(id);
  }, [calledEnd, reloadLive]);

  // Sounds (barber = staff: preloaded + cached here, never on customer screens).
  // A NEW ledger line since the last data → cash (credit) or discount (deduction) cue.
  useStaffSounds();
  const seenLedger = useRef<Set<string> | null>(null);
  useEffect(() => {
    const rows = d?.ledger;
    if (!rows) return;
    if (!seenLedger.current) {
      seenLedger.current = new Set(rows.map((r) => r.id)); // first load: remember, no sound
      return;
    }
    const fresh = rows.filter((r) => !seenLedger.current!.has(r.id));
    rows.forEach((r) => seenLedger.current!.add(r.id));
    const newest = fresh[0];
    if (newest) {
      const s = soundForMovement(newest.type === 'service' ? 'commission' : newest.type, Number(newest.amount));
      if (s) void playSound(s);
    }
  }, [d?.ledger]);

  if (!d) {
    return (
      <>
        <TopBar title={t('barberSpace')} onLogout={logout} />
        <main className="mx-auto max-w-3xl px-4 py-6">
          <NetworkBanner variant="staff" offline={live.offline} onRetry={live.refresh} />
          {live.error && live.error.code !== 'UNAUTHORIZED' ? <Card className="text-red-600">{errText(live.error)}</Card> : <Spinner />}
        </main>
      </>
    );
  }

  const b = d.barber;
  const callBlock = d.serveBlock?.call ?? null;
  const head = d.headId ? d.tickets.find((x) => x.id === d.headId) : undefined;
  const inService = d.tickets.some((x) => x.status === 'in_service');
  const owner = !!d.ownerMode;
  const svcById = new Map(d.services.map((s) => [s.id, s]));
  const offerById = new Map(d.offers.map((o) => [o.id, o]));

  return (
    <>
      {/* optional fingerprint / face lock (OFF unless the barber enabled it in Settings) */}
      <DeviceLockGate scope={owner ? 'owner' : 'barber'} onFallback={logout} />
      <TopBar title={owner ? t('workMode') : t('barberSpace')} onLogout={logout} push={owner ? undefined : BARBER_PUSH} lockScope={owner ? 'owner' : 'barber'}>
        {/* Owner work mode: one tap back to the owner dashboard */}
        {owner && (
          <ActionButton
            onClick={() => backToOwner()}
            title={t('backToOwner')}
            aria-label={t('backToOwner')}
            className="btn3d btn3d-primary inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-black"
          >
            <Ico name="owner" size={15} /> <span className="hidden sm:inline">{t('backToOwner')}</span>
          </ActionButton>
        )}
      </TopBar>
      <main className="mx-auto max-w-3xl space-y-4 px-4 pb-28 pt-4">
        <NetworkBanner variant="staff" offline={live.offline} fromCache={live.fromCache} onRetry={live.refresh} />
        {!owner && <NotifyPrompt target={BARBER_PUSH} />}

        {owner && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border-2 border-brand-500/60 bg-brand-50 p-3 text-sm dark:bg-brand-500/10">
            <Icon3D name="work" size="sm" tone="amber" />
            <div className="min-w-0 flex-1">
              <div className="font-black">{t('workModeAs', { n: b.display_name })}</div>
              <div className="text-xs text-zinc-500">{t('workModeHint')}</div>
            </div>
            <ActionButton onClick={() => backToOwner(true)} className="btn3d btn3d-soft inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-bold">
              <Ico name="switch" size={14} /> {t('changeBarber')}
            </ActionButton>
            <ActionButton onClick={() => backToOwner()} className="btn3d btn3d-primary inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-black">
              <Ico name="owner" size={14} /> {t('backToOwner')}
            </ActionButton>
          </div>
        )}

        {/* Compact header: who + chair status (always visible) */}
        <Card className="space-y-3">
          <div className="flex items-center gap-3">
            <Icon3D name="barber" size="lg" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xl font-black">{b.display_name}</div>
              <div className="text-xs text-zinc-500">
                {d.branch.name} · {t('chair', { n: b.chair_number })}
              </div>
            </div>
            <RefreshButton onClick={live.refresh} since={live.fetchedAt} small />
          </div>
          <LiveStatusBadge b={d.day} />
          {d.counter && (
            <div className="flex items-center gap-3 rounded-2xl bg-zinc-100 px-4 py-3 dark:bg-zinc-800">
              <div className="min-w-0 flex-1">
                <div className="text-base font-bold">{t('todayTotal')}</div>
                <div className="text-sm text-zinc-500">{t(d.counter.mode === 'daily' ? 'todayTotalDaily' : d.counter.mode === 'weekly' ? 'todayTotalWeekly' : 'todayTotalMonthly')}</div>
              </div>
              <div className="num whitespace-nowrap text-2xl font-black text-emerald-700 dark:text-emerald-400">{mask(money(d.counter.amount))}</div>
              <button onClick={toggleHide} aria-pressed={hideBalance} aria-label={t('hideAmounts')} className="-me-2 grid h-11 w-11 shrink-0 place-items-center rounded-xl text-zinc-500">
                <Ico name={hideBalance ? 'eyeOff' : 'eye'} size={20} />
              </button>
            </div>
          )}
          <div className="grid grid-cols-3 gap-2">
            {(['available', 'on_break', 'closed'] as ChairStatus[]).map((s) => (
              <ActionButton
                key={s}
                disabled={b.chair_status === s || (s !== 'available' && inService) || (s === 'available' && !!d.dayOff)}
                onClick={() => tryAct({ type: 'chair_status', status: s }, { queueable: true })}
                className={cx(
                  'btn3d inline-flex items-center justify-center gap-1.5 min-h-14 rounded-xl py-3 text-base font-black',
                  b.chair_status === s ? (s === 'available' ? 'btn3d-success' : s === 'on_break' ? 'btn3d-primary' : 'btn3d-danger') : 'btn3d-soft',
                  b.chair_status === s && '!opacity-100', // the current state is shown, not "unavailable"
                )}
              >
                <Ico name={s === 'available' ? 'chair' : s === 'on_break' ? 'coffee' : 'lock'} />
                {s === 'available' ? t('chairAvailable') : s === 'on_break' ? t('chairOnBreak') : t('chairClosed')}
              </ActionButton>
            ))}
          </div>
        </Card>

        {d.dayOff && (
          <Card className="flex items-center gap-3 border-amber-500 bg-amber-50 dark:bg-amber-500/10">
            <Icon3D name="vacation" size="sm" tone="sky" />
            <span className="flex-1 font-bold">
              {t('daysOff')}{d.dayOff.id !== 'weekly' && <>: <span className="num">{d.dayOff.start_date} → {d.dayOff.end_date}</span></>}
            </span>
            <Button variant="success" disabled={busy} onClick={() => tryAct({ type: 'return_now' })}>
              <Ico name="back" /> {t('returnNow')}
            </Button>
          </Card>
        )}

        {d.closingAlert && tab === 'queue' && (
          <div className="flex items-center gap-2 rounded-2xl border-2 border-red-500 bg-red-50 p-3 text-sm font-bold text-red-700 dark:bg-red-500/10 dark:text-red-300">
            <Ico name="warning" size={18} /> {t('closingAlert', { c: fmtTime(d.day.closeAt), t: fmtTime(d.queueEndsAt) })}
          </div>
        )}

        {tab !== 'queue' && tab !== 'expenses' && <DayIndicator />}

        {/* ------------------------------------------------------------ QUEUE */}
        {tab === 'queue' && (
          <>
            {!owner && d.attendance && <ShiftCard shift={d.attendance} onCheckIn={() => tryAct({ type: 'check_in' })} />}
            <AutoClosedCard rows={d.autoClosed ?? []} onRestore={(id) => tryAct({ type: 'restore_ticket', ticketId: id })} onCheckPrice={() => (setDoneOpen(true), document.getElementById('done-today')?.scrollIntoView({ behavior: 'smooth' }))} />

            <Card className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="flex flex-1 items-center gap-2 text-lg font-extrabold">
                  <Icon3D name="people" size="sm" /> {t('myQueue')} <Badge tone="amber">{d.day.waitingCount}</Badge>
                </h2>
              </div>
              {/* the two things done all day: big, side by side */}
              <div className="grid grid-cols-2 gap-2">
                <Button className="min-h-16 !text-lg" disabled={busy || !!callBlock || !head || head.status === 'called'} onClick={() => tryAct({ type: 'call_next' })}>
                  <Ico name="call" size={20} /> {t('callNext')}
                </Button>
                <Button className="min-h-16 !text-lg" variant="soft" disabled={!!d.serveBlock?.walkin} onClick={() => setWalkInOpen(true)}>
                  <Ico name="plus" size={20} /> {t('addWalkIn')}
                </Button>
              </div>

              {callBlock && (
                <div className="flex items-center gap-2 rounded-2xl border border-amber-500/60 bg-amber-50 p-3 text-sm font-semibold text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                  <Ico name="lock" size={16} /> {errorKeys[callBlock] ? t(errorKeys[callBlock]) : callBlock}
                </div>
              )}

              {ordered.length === 0 && <p className="py-4 text-center text-zinc-500">{t('noTickets')}</p>}
              <ul className="space-y-2">
                {ordered.map(({ q, t: tk }) => {
                  const graceLeft =
                    tk.status === 'called' && tk.called_at
                      ? Math.ceil((new Date(tk.called_at).getTime() + (tk.grace_minutes ?? d.graceMinutes) * 60_000 - now) / 60_000)
                      : null;
                  return (
                    <li
                      key={tk.id}
                      // stable name → after call/start/complete the row glides to its new place
                      style={{ viewTransitionName: `q-${tk.id}` }}
                      className={cx(
                        'anim-in rounded-2xl border p-3',
                        tk.game_reward && 'reward-card',
                        tk.status === 'in_service'
                          ? 'border-emerald-500 bg-emerald-500/10'
                          : tk.status === 'called'
                            ? 'border-amber-500 bg-amber-500/10'
                            : 'border-zinc-200 dark:border-zinc-800',
                      )}
                    >
                      <div className="flex items-center gap-3">
                        <div className="num w-10 text-center text-2xl font-black">{tk.queue_number}</div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 font-extrabold">
                            <span className="truncate">{tk.client_name}</span>
                            {tk.id === head?.id && <Badge tone="amber"><Ico name="skip" size={11} /> {t('nextInLine')}</Badge>}
                            {tk.is_walk_in && <Badge tone="blue">{t('walkIn')}</Badge>}
                            {tk.game_reward && <RewardBadge reward={tk.game_reward} expected={Number(tk.expected_price)} />}
                            {tk.is_booking && <Badge tone="violet">{t('booking')}</Badge>}
                            {q.beyondClosing && (
                              <Badge tone="red">
                                <Ico name="warning" size={11} /> {t('closeTime')}
                              </Badge>
                            )}
                          </div>
                          {/* What the client chose when taking the turn → agreed before starting */}
                          <div className="mt-1 flex flex-wrap gap-1">
                            {tk.offer_id && offerById.get(tk.offer_id) && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2 py-0.5 text-sm font-black text-violet-700 dark:text-violet-300">
                                <Ico name="gift" size={11} /> {lang === 'ar' ? offerById.get(tk.offer_id)!.title_ar : offerById.get(tk.offer_id)!.title_darja}
                              </span>
                            )}
                            {tk.service_ids.map((sid) => {
                              const s = svcById.get(sid);
                              return s ? (
                                <span key={sid} className="inline-flex items-center gap-1 rounded-full bg-brand-500/15 px-2 py-0.5 text-sm font-black text-brand-800 dark:text-brand-200">
                                  <Ico name={serviceIcon(s.emoji)} size={11} /> {lang === 'ar' ? s.name_ar : s.name_darja}
                                </span>
                              ) : null;
                            })}
                            {!tk.offer_id && tk.service_ids.length === 0 && <span className="text-sm text-zinc-500">{t('noServicesChosen')}</span>}
                          </div>
                          <div className="mt-1 text-sm text-zinc-500">
                            ~{tk.duration_minutes} {t('minShort')} · {money(tk.expected_price)}
                          </div>
                        </div>
                        <div className="text-end">
                          <div className="num text-lg font-black">{fmtTime(tk.status === 'in_service' ? q.endAt : q.startAt)}</div>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {/* Strictly sequential: only the head of the line can be started */}
                        {tk.id === head?.id && !inService && (
                          <Button size="lg" className="w-full" disabled={busy || !!callBlock} onClick={() => tryAct({ type: 'start', ticketId: tk.id })}>
                            <Ico name="play" /> {t('startNext')}
                          </Button>
                        )}
                        {tk.status === 'in_service' && (
                          <Button size="lg" className="w-full" variant="success" disabled={busy} onClick={() => setCompleteT(tk)}>
                            <Ico name="check" /> {t('complete')}
                          </Button>
                        )}
                        {tk.status === 'called' && graceLeft !== null && (
                          <Button size="sm" variant="ghost" disabled={busy || graceLeft > 0} onClick={() => tryAct({ type: 'no_show', ticketId: tk.id })}>
                            <Ico name="skip" /> {graceLeft > 0 ? t('graceLeft', { n: graceLeft }) : t('skipNoShow')}
                          </Button>
                        )}
                      </div>
                      <details className="mt-1">
                        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center gap-2 text-sm font-bold text-zinc-500">
                          {t('ticketMore')} <Ico name="chevron" size={13} className="fold-arrow" />
                        </summary>
                        <div className="grid grid-cols-2 gap-2 pt-1">
                        {/* alert on the customer's phone, even with the app closed */}
                        {tk.status !== 'in_service' && !tk.is_walk_in && (
                          <Button
                            variant="soft"
                            onClick={async () => {
                              try {
                                const r = await apiPost<{ sent: boolean }>('/api/barber/action', { type: 'remind', ticketId: tk.id });
                                toast(t(r.sent ? 'remindSent' : 'remindNoPush'), r.sent ? 'ok' : 'info');
                                return r.sent;
                              } catch (e) {
                                toast(errText(e), 'err');
                                return false;
                              }
                            }}
                          >
                            <Ico name="call" /> {t('remindBtn')}
                          </Button>
                        )}
                        {tk.status !== 'in_service' && (
                          <Button
                            variant="ghost"
                            className="text-red-600 dark:text-red-400"
                            disabled={busy}
                            onClick={async () => (await ask({ message: `${tk.queue_number} · ${tk.client_name} — ${t('confirmDeleteTicket')}`, danger: true, confirmLabel: t('delete') })) && tryAct({ type: 'cancel_ticket', ticketId: tk.id })}
                          >
                            <Ico name="trash" /> {t('delete')}
                          </Button>
                        )}
                          <Button variant="soft" onClick={() => setQrT({ code: tk.ticket_code, number: tk.queue_number, name: tk.client_name })}>
                            <Ico name="qr" /> QR
                          </Button>
                        </div>
                            {tk.client_phone && (
                              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
                                <a href={`tel:${tk.client_phone}`} className="underline" dir="ltr">
                                  {tk.client_phone}
                                </a>
                                <WhatsAppButton
                                  phone={tk.client_phone}
                                  text={t('waReminderText', { n: tk.client_name, q: tk.queue_number, t: fmtTime(q.startAt), s: d.branch.name })}
                                />
                              </div>
                            )}
                      </details>
                    </li>
                  );
                })}
              </ul>
            </Card>

            {/* credits ("نوار"): services done, not paid yet – not cash until settled */}
            {d.credits && d.credits.length > 0 && (
              <CreditsCard rows={d.credits} onSettle={(id) => tryAct({ type: 'settle_credit', txId: id }, { okMsg: t('creditSettledOk') })} />
            )}
            <Card id="done-today">
              <details open={doneOpen} onToggle={(e) => setDoneOpen(e.currentTarget.open)}>
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-lg font-extrabold">
                <Icon3D name="scissors" size="sm" /> {t('todaysWork')} <Badge>{t('services_count', { n: d.transactions.length })}</Badge>
              <Ico name="chevron" size={16} className="fold-arrow ms-auto text-zinc-500" /></summary>
              {d.transactions.length === 0 && <p className="text-sm text-zinc-500">—</p>}
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {d.transactions.map((x) => (
                  <li key={x.id} className="flex items-center gap-2 py-2 text-sm" style={{ viewTransitionName: `tx-${x.id}` }}>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-bold">
                        {x.client_name || '—'} · {x.description}
                      </div>
                      <div className="text-xs text-zinc-500">
                        <span className="num">{fmtTime(x.created_at)}</span> · {money(x.final_price)}
                        {x.discrepancy_type !== 'none' && (
                          <Badge tone={x.discrepancy_type === 'decrease' ? 'red' : 'blue'} className="ms-1">
                            {x.discrepancy_type === 'decrease' ? '↓' : '↑'} {x.discrepancy_reason || ''}
                          </Badge>
                        )}
                      </div>
                    </div>
                    <div className="text-end">
                      <div className="text-[10px] text-zinc-500">{t('payout')}</div>
                      <div className="num font-black text-emerald-600 dark:text-emerald-400">+{mask(money(x.payout))}</div>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => setEditTx(x)} aria-label={t('editAmount')}>
                      <Ico name="edit" />
                    </Button>
                  </li>
                ))}
              </ul>
              </details>
            </Card>
          </>
        )}

        {/* ------------------------------------------------------------ TOMORROW */}
        {tab === 'tomorrow' && (
          <>
            <Button size="lg" className="w-full" onClick={() => setBookOpen(true)}>
              <Ico name="plus" /> {t('tomorrowAdd')}
            </Button>
            {d.tomorrow && <TomorrowCard data={d.tomorrow} services={d.services} offers={d.offers} />}
          </>
        )}

        {/* ------------------------------------------------------------ SCHEDULE */}
        {tab === 'schedule' && (
          <>
            {/* the three things a barber needs to say about his time: one tap each */}
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['door', 'setAway', () => setBreakOpen('away')],
                  ['coffee', 'addBreak', () => setBreakOpen('break')],
                  ['vacation', 'addDayOff', () => (setDayOffEdit(null), setDayOffOpen(true))],
                ] as const
              ).map(([icon, label, go]) => (
                <Button key={label} variant="soft" className="min-h-24 flex-col !gap-2 !px-2 !text-base" onClick={() => go()}>
                  <Ico name={icon} size={26} className="text-brand-600 dark:text-brand-400" /> {t(label)}
                </Button>
              ))}
            </div>
            <HoursCard barber={b} branch={d.branch} onSave={(body) => act({ type: 'set_hours', ...body }, { okMsg: t('done') })} />
            {d.rules.some((r) => r.is_active) && <Card className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="flex flex-1 items-center gap-2 text-lg font-extrabold">
                  <Icon3D name="coffee" size="sm" tone="sky" /> {t('breaksSchedule')}
                </h2>
              </div>
              <ul className="space-y-1.5">
                {d.rules
                  .filter((r) => r.is_active)
                  .map((r) => (
                    <li key={r.id} className="flex items-center gap-2 rounded-xl bg-zinc-100 px-3 py-2 text-sm dark:bg-zinc-800">
                      <span className="font-bold">{t(labelKey[r.label] ?? 'lblCustom')}</span>
                      <span className="num">
                        {r.kind === 'away_until_close' ? t('awayUntilClose', { t: r.start_time.slice(0, 5) }) : `${r.start_time.slice(0, 5)} – ${r.end_time?.slice(0, 5)}`}
                      </span>
                      <span className="text-xs text-zinc-500">
                        {r.days_of_week?.length ? r.days_of_week.map((x) => dayNames(lang)[x]).join('، ') : t('everyDay')}
                      </span>
                      {r.effective_from > localDate() && <Badge tone="violet">{t('effectiveTomorrow')}</Badge>}
                      <ActionButton iconOnly className="ms-auto text-red-600" onClick={async () => (await ask({ message: t('confirmDelete'), danger: true, confirmLabel: t('delete') })) && tryAct({ type: 'delete_rule', ruleId: r.id })}>
                        <Ico name="x" />
                      </ActionButton>
                    </li>
                  ))}
              </ul>
            </Card>}

            {d.daysOff.length > 0 && <Card className="space-y-3">
              <div className="flex items-center gap-2">
                <h2 className="flex flex-1 items-center gap-2 text-lg font-extrabold">
                  <Icon3D name="vacation" size="sm" tone="violet" /> {t('daysOff')}
                </h2>
              </div>
              <ul className="space-y-1.5">
                {d.daysOff.map((x) => (
                  <li key={x.id} className="flex items-center gap-2 rounded-xl bg-zinc-100 px-3 py-2 text-sm dark:bg-zinc-800">
                    <span className="num font-bold">
                      {x.start_date} → {x.end_date}
                    </span>
                    <span className="text-zinc-500">{x.reason}</span>
                    <button className="ms-auto rounded-lg p-1 text-zinc-500 hover:text-brand-600" title={t('edit')} aria-label={t('edit')} onClick={() => (setDayOffEdit(x), setDayOffOpen(true))}>
                      <Ico name="edit" size={14} />
                    </button>
                    <ActionButton iconOnly className="text-red-600" onClick={async () => (await ask({ message: t('confirmDelete'), danger: true, confirmLabel: t('delete') })) && tryAct({ type: 'delete_day_off', id: x.id })}>
                      <Ico name="x" />
                    </ActionButton>
                  </li>
                ))}
              </ul>
            </Card>}
            <Fold icon="gear" title={t('otherSettings')}>
              <Toggle checked={b.is_present_today} onChange={(v) => tryAct({ type: 'set_present', present: v }, { queueable: true })} label={t('presentToday')} />
              {/* Grace period chosen by the barber: a called client who doesn't show up expires by itself */}
              <div className="mt-3 flex flex-wrap items-center gap-2 text-base">
                <span className="flex items-center gap-1.5 font-bold text-zinc-500">
                  <Ico name="hourglass" size={14} /> {t('graceChoice')}
                </span>
                <div className="flex w-full gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800">
                  {(d.graceOptions ?? [10, 15]).map((m) => (
                    <ActionButton
                      key={m}
                      disabled={d.graceMinutes === m}
                      onClick={() => tryAct({ type: 'set_grace', minutes: m })}
                      className={cx(
                        'num min-h-11 flex-1 rounded-lg px-2 text-sm font-black',
                        d.graceMinutes === m ? 'btn3d-soft-active !cursor-default !opacity-100' : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white',
                      )}
                    >
                      {m} {t('minShort')}
                    </ActionButton>
                  ))}
                </div>
              </div>

            </Fold>
          </>
        )}

        {/* ------------------------------------------------------------ EXPENSES */}
        {tab === 'expenses' && (
          <Card className="space-y-3">
            <div className="flex items-center gap-2">
              <h2 className="flex flex-1 items-center gap-2 text-lg font-extrabold">
                <Icon3D name="cart" size="sm" tone="violet" /> {t('sideExpense')}
              </h2>
            </div>
            <Button size="lg" className="w-full" onClick={() => setExpenseOpen(true)}>
              <Ico name="plus" /> {t('addExpense')}
            </Button>
            {d.expenses.length === 0 && <p className="text-sm text-zinc-500">—</p>}
            <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
              {d.expenses.map((x) => (
                <li key={x.id} className={cx('flex items-center gap-2 py-2', x.deleted_at && 'opacity-40')} title={x.deleted_at ? t('deletedNotCounted') : undefined}>
                  <span className={cx('flex-1 font-bold', x.deleted_at && 'line-through')}>{x.description}</span>
                  {x.deleted_at && <Badge tone="red">{t('deletedTag')}</Badge>}
                  <Badge>{t(catKey[x.category] ?? 'catOther')}</Badge>
                  <Badge tone={x.paid_by === 'barber_pocket' ? 'violet' : 'zinc'}>
                    {x.paid_by === 'barber_pocket' ? t('paidBarberPocket') : x.paid_by === 'owner' ? t('paidOwner') : t('paidShopCash')}
                  </Badge>
                  <span className="num font-black">{money(x.amount)}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {/* products wallet: sold products add, stock purchases withdraw (apart from expenses) */}
        {tab === 'expenses' && d.products && (
          <Fold icon="bag" tone="amber" title={t('productsWallet')}>
            <ProductsWallet balance={d.products.balance} moves={d.products.moves} onMove={(body) => act({ type: 'product_move', ...body }, { okMsg: t('done') })} />
          </Fold>
        )}

      </main>

      {/* Floating salon QR (bottom-right, one-handed): clients scan it to take a turn */}
      <button
        onClick={() => setSalonQrOpen(true)}
        aria-label={t('salonQr')}
        title={t('salonQr')}
        className="btn3d btn3d-primary fixed bottom-24 right-4 z-30 flex h-14 w-14 items-center justify-center rounded-2xl shadow-2xl"
        style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
      >
        <Ico name="qr" size={26} />
      </button>
      <Modal open={salonQrOpen} onClose={() => setSalonQrOpen(false)} title={t('salonQr')}>
        <SalonQrSheet slug={d.branch.slug} name={d.branch.name} barberId={b.id} barberName={b.display_name} />
      </Modal>

      {/* Bottom navigation – separate views (shared with the owner dashboard) */}
      <BottomNav
        items={TABS.map((x) => ({ ...x, label: t(x.label), badge: x.id === 'queue' ? d.day.waitingCount : undefined }))}
        value={tab}
        onChange={setTab}
      />

      <BookTomorrowModal
        open={bookOpen}
        onClose={() => setBookOpen(false)}
        services={d.services}
        offers={d.offers}
        defaultTime={d.branch.open_time.slice(0, 5)}
        onSubmit={async (body) => {
          await act({ type: 'add_booking', ...body }, { okMsg: t('done') });
          setBookOpen(false);
        }}
      />
      <WalkInModal
        open={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        services={d.services}
        offers={d.offers}
        onSubmit={async (body) => {
          const r = (await act({ type: 'add_walkin', ...body }, { queueable: true })) as { code?: string; number?: number } | { queued: true };
          setWalkInOpen(false);
          if (!isQueued(r) && r.code) setQrT({ code: r.code, number: r.number ?? 0, name: String(body.name) });
        }}
      />
      {completeT && (
        <CompleteModal
          ticket={completeT}
          services={d.services}
          offers={d.offers}
          onClose={() => setCompleteT(null)}
          onSubmit={async (body) => {
            await act({ type: 'complete', ticketId: completeT.id, ...body }, { queueable: true, okMsg: t('done') });
            setCompleteT(null);
          }}
        />
      )}
      {editTx && (
        <EditPriceModal
          tx={editTx}
          onClose={() => setEditTx(null)}
          onSubmit={async (body) => {
            await act({ type: 'edit_price', txId: editTx.id, ...body }, { okMsg: t('done') });
            setEditTx(null);
          }}
        />
      )}
      {breakOpen && (
        <BreakModal
          kind={breakOpen}
          onClose={() => setBreakOpen(null)}
          onSubmit={async (body) => {
            await act({ type: 'add_rule', ...body }, { okMsg: t('done') });
            setBreakOpen(null);
          }}
        />
      )}
      <DayOffModal
        key={dayOffEdit?.id ?? 'new'}
        open={dayOffOpen}
        value={dayOffEdit}
        onClose={() => setDayOffOpen(false)}
        onSubmit={async (body) => {
          await act({ type: 'add_day_off', ...body, id: dayOffEdit?.id }, { okMsg: t('done') });
          setDayOffOpen(false);
        }}
      />
      <ExpenseModal
        open={expenseOpen}
        onClose={() => setExpenseOpen(false)}
        onSubmit={async (body) => {
          await act({ type: 'add_expense', ...body }, { queueable: true, okMsg: t('done') });
          setExpenseOpen(false);
        }}
      />
      <Modal open={!!qrT} onClose={() => setQrT(null)} title={t('ticketQr')}>
        {qrT && <TicketQr {...qrT} />}
      </Modal>
    </>
  );
}

/** The salon's public QR (opens /salon/<slug>): shown from the floating button. */
function SalonQrSheet({ slug, name, barberId, barberName }: { slug: string; name: string; barberId: string; barberName: string }) {
  const { t } = usePrefs();
  const base = (process.env.NEXT_PUBLIC_SITE_URL || (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/+$/, '');
  // this barber's QR: opens a new turn with him already chosen (only name + phone left)
  const url = `${base}/salon/${slug}?b=${barberId}`;
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <div className="font-black">
        {name} · {barberName}
      </div>
      <div className="rounded-2xl bg-white p-4 shadow-inner">
        <QRCodeSVG value={url} size={260} level="M" />
      </div>
      <p className="text-sm text-zinc-500">{t('salonQrHint')}</p>
      <div className="num max-w-full truncate rounded-xl bg-zinc-100 px-3 py-1.5 font-mono text-xs dark:bg-zinc-800" dir="ltr">
        {url}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function TicketQr({ code, number, name }: { code: string; number: number; name: string }) {
  const { t } = usePrefs();
  const url = typeof window !== 'undefined' ? `${window.location.origin}/ticket/${code}` : '';
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <div className="num text-6xl font-black text-brand-600 dark:text-brand-400">{number}</div>
      <div className="text-xl font-extrabold">{name}</div>
      <div className="rounded-2xl bg-white p-4">
        <QRCodeSVG value={url} size={220} />
      </div>
      <div className="text-sm text-zinc-500">{t('scanToFollow')}</div>
      <div className="font-mono text-lg font-black tracking-widest">{code}</div>
    </div>
  );
}

type Submit = (body: Record<string, unknown>) => Promise<void>;

function WalkInModal({ open, onClose, services, offers, onSubmit }: { open: boolean; onClose: () => void; services: ServiceBubble[]; offers: OfferWithFlag[]; onSubmit: Submit }) {
  const { t } = usePrefs();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [offerId, setOfferId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setName('');
      setPhone('');
      setServiceIds([]);
      setOfferId(null);
    }
  }, [open]);
  return (
    <Modal open={open} onClose={onClose} title={t('addWalkIn')}>
      <p className="mb-3 text-sm text-zinc-500">{t('walkInHint')}</p>
      <div className="space-y-4">
        <Field label={t('name')}>
          <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={60} />
        </Field>
        <Field label={`${t('phone')} (${t('optional')})`}>
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" maxLength={20} dir="ltr" />
        </Field>
        <ServicePicker services={services} offers={offers} serviceIds={serviceIds} offerId={offerId} onChange={(s, o) => (setServiceIds(s), setOfferId(o))} />
        <Button
          className="w-full"
          disabled={busy || !name.trim()}
          onClick={async () => {
            setBusy(true);
            const ok = await onSubmit({ name: name.trim(), phone: phone.trim(), serviceIds, offerId }).then(() => true, () => false);
            setBusy(false);
            return ok;
          }}
        >
          <Ico name="plus" /> {t('add')}
        </Button>
      </div>
    </Modal>
  );
}

/** Barber adds a customer to TOMORROW at any time (verbal agreement) – no hours restriction. */
function BookTomorrowModal({
  open,
  onClose,
  services,
  offers,
  defaultTime,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  services: ServiceBubble[];
  offers: OfferWithFlag[];
  defaultTime: string;
  onSubmit: Submit;
}) {
  const { t } = usePrefs();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [time, setTime] = useState(defaultTime);
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [offerId, setOfferId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setName('');
      setPhone('');
      setTime(defaultTime);
      setServiceIds([]);
      setOfferId(null);
    }
  }, [open, defaultTime]);
  return (
    <Modal open={open} onClose={onClose} title={<><Ico name="calendar" /> {t('addTomorrow')}</>}>
      <p className="mb-3 text-sm text-zinc-500">{t('addTomorrowHint')}</p>
      <div className="space-y-4">
        <div className="grid grid-cols-[1fr_8rem] gap-3">
          <Field label={t('name')}>
            <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={60} />
          </Field>
          <Field label={t('bookTime')}>
            <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} dir="ltr" />
          </Field>
        </div>
        <Field label={`${t('phone')} (${t('optional')})`}>
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" maxLength={20} dir="ltr" />
        </Field>
        <ServicePicker services={services} offers={offers} serviceIds={serviceIds} offerId={offerId} onlyActiveOffers={false} onChange={(s, o) => (setServiceIds(s), setOfferId(o))} />
        <Button
          className="w-full"
          disabled={busy || !name.trim() || !/^\d{2}:\d{2}$/.test(time)}
          onClick={async () => {
            setBusy(true);
            const ok = await onSubmit({ name: name.trim(), phone: phone.trim(), time, serviceIds, offerId }).then(
              () => true,
              () => false,
            );
            setBusy(false);
            return ok;
          }}
        >
          <Ico name="calendar" /> {t('addTomorrow')} · <span className="num">{time}</span>
        </Button>
      </div>
    </Modal>
  );
}

function CompleteModal({
  ticket,
  services,
  offers,
  onClose,
  onSubmit,
}: {
  ticket: QueueTicket;
  services: ServiceBubble[];
  offers: OfferWithFlag[];
  onClose: () => void;
  onSubmit: Submit;
}) {
  const { t } = usePrefs();
  const [serviceIds, setServiceIds] = useState<string[]>(ticket.service_ids);
  const [offerId, setOfferId] = useState<string | null>(ticket.offer_id);
  const expected = selectionSummary(serviceIds, offerId, services, offers).price;
  const prize = ticket.game_reward && ticket.game_reward.type !== 'coins' ? ticket.game_reward : null;
  // prize applied (default): the price field = what the customer pays; the service is recorded at
  // full value and the prize's worth is booked as a "loyalty" expense by the server
  const [applyPrize, setApplyPrize] = useState(!!prize);
  const pm = applyPrize ? prizeMath(prize, expected) : null;
  const [finalPrice, setFinalPrice] = useState(String(prizeMath(prize, Number(ticket.expected_price))?.collect ?? ticket.expected_price));
  const [reason, setReason] = useState('');
  // paid now, or credit ("نوار") the customer pays later
  const [credit, setCredit] = useState(false);
  const [creditPhone, setCreditPhone] = useState(ticket.client_phone ?? '');
  const [busy, setBusy] = useState(false);
  const fp = Number(finalPrice);
  // compared with what is due after the prize (the prize itself is not a discount)
  const due = pm ? pm.collect : expected;
  const decrease = fp < due;
  const increase = fp > due;

  return (
    <Modal open onClose={onClose} title={`${t('completeService')} · ${ticket.client_name}`} wide>
      <div className="space-y-4">
        {prize && (
          <div className="reward-card space-y-2 rounded-2xl border p-3 text-sm font-bold">
            <RewardBadge reward={prize} expected={expected} />
            <Toggle
              checked={applyPrize}
              onChange={(v) => {
                setApplyPrize(v);
                setFinalPrice(String(v ? prizeMath(prize, expected)?.collect ?? expected : expected));
              }}
              label={t('prizeApplyHint')}
            />
            {pm && pm.worth > 0 && <p className="text-xs font-semibold text-zinc-500">{t('prizeBookedNote', { a: money(pm.worth) })}</p>}
          </div>
        )}
        <ServicePicker
          services={services}
          offers={offers}
          serviceIds={serviceIds}
          offerId={offerId}
          onlyActiveOffers={false}
          onChange={(s, o) => {
            setServiceIds(s);
            setOfferId(o);
            const price = selectionSummary(s, o, services, offers).price;
            setFinalPrice(String(applyPrize ? prizeMath(prize, price)?.collect ?? price : price));
          }}
        />
        <Field label={`${t('finalPrice')} (${alamiConfig.currency})`}>
          <Input type="number" inputMode="decimal" min={0} value={finalPrice} onChange={(e) => setFinalPrice(e.target.value)} dir="ltr" className="text-xl font-black" />
        </Field>
        <div className="text-sm text-zinc-500">
          {t('expectedPrice')}: <b className="num">{money(expected)}</b>
          {pm && (
            <>
              {' '}· {t('prizeCollect', { a: money(pm.collect) })}
            </>
          )}
        </div>
        {decrease && (
          <Field label={<><Ico name="warning" /> {t('reasonRequiredDecrease')}</>}>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          </Field>
        )}
        {increase && (
          <>
            <p className="rounded-xl bg-sky-100 p-3 text-sm font-semibold text-sky-900 dark:bg-sky-500/10 dark:text-sky-200"><Ico name="info" /> {t('increaseHint')}</p>
            <Field label={`${t('note')} (${t('optional')})`}>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
            </Field>
          </>
        )}
        {/* how is it paid: now, or credit ("نوار") */}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setCredit(false)} className={cx('btn3d rounded-2xl py-3 text-sm font-black', !credit ? 'btn3d-success' : 'btn3d-soft')}>
            <Ico name="cash" /> {t('paidNow')}
          </button>
          <button type="button" onClick={() => setCredit(true)} className={cx('btn3d rounded-2xl py-3 text-sm font-black', credit ? 'btn3d-danger' : 'btn3d-soft')}>
            <Ico name="ledger" /> {t('payCredit')}
          </button>
        </div>
        {credit && (
          <div className="credit-row space-y-2 rounded-2xl p-3">
            <p className="text-xs font-bold">{t('creditNote')}</p>
            <Field label={`${t('phone')} (${t('optional')})`}>
              <Input value={creditPhone} onChange={(e) => setCreditPhone(e.target.value)} inputMode="tel" maxLength={20} dir="ltr" />
            </Field>
          </div>
        )}
        <Button
          variant={credit ? 'danger' : 'success'}
          size="lg"
          className="w-full"
          disabled={busy || !(fp >= 0) || finalPrice === '' || (decrease && !reason.trim())}
          onClick={async () => {
            setBusy(true);
            const ok = await onSubmit({
              serviceIds,
              offerId,
              finalPrice: fp,
              reason: reason || (pm ? `${t('winner')}: ${prize!.label}` : ''),
              prizeApplied: !!pm,
              credit,
              creditPhone: credit ? creditPhone.trim() : undefined,
            }).then(
              () => true,
              () => false,
            );
            setBusy(false);
            return ok;
          }}
        >
          <Ico name={credit ? 'ledger' : 'check'} /> {credit ? t('completeCredit') : t('complete')} · {money(fp || 0)}
        </Button>
      </div>
    </Modal>
  );
}

function EditPriceModal({ tx, onClose, onSubmit }: { tx: BarberTx; onClose: () => void; onSubmit: Submit }) {
  const { t } = usePrefs();
  const [price, setPrice] = useState(String(tx.final_price));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const lower = Number(price) < tx.final_price;
  return (
    <Modal open onClose={onClose} title={t('editAmount')}>
      <div className="space-y-3">
        <div className="text-sm text-zinc-500">
          {tx.client_name} · {tx.description} · {t('expectedPrice')} <b className="num">{money(tx.expected_price)}</b>
        </div>
        <Field label={t('finalPrice')}>
          <Input type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)} dir="ltr" />
        </Field>
        <Field label={lower ? <><Ico name="warning" /> {t('reasonRequiredDecrease')}</> : `${t('reason')} (${t('optional')})`}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
        </Field>
        <Button
          className="w-full"
          disabled={busy || price === '' || (lower && !reason.trim())}
          onClick={async () => {
            setBusy(true);
            const ok = await onSubmit({ newPrice: Number(price), reason }).then(() => true, () => false);
            setBusy(false);
            return ok;
          }}
        >
          {t('save')}
        </Button>
      </div>
    </Modal>
  );
}

function BreakModal({ kind, onClose, onSubmit }: { kind: 'break' | 'away'; onClose: () => void; onSubmit: Submit }) {
  const { t, lang } = usePrefs();
  const [label, setLabel] = useState('lunch');
  const [start, setStart] = useState(kind === 'away' ? '18:00' : '13:00');
  const [end, setEnd] = useState('14:00');
  const [days, setDays] = useState<number[]>([]);
  const [applyToday, setApplyToday] = useState(false);
  const [busy, setBusy] = useState(false);
  const names = dayNames(lang);
  return (
    <Modal open onClose={onClose} title={kind === 'away' ? t('setAway') : t('addBreak')}>
      <div className="space-y-3">
        {kind === 'break' && (
          <Field label={t('note')}>
            <Select value={label} onChange={(e) => setLabel(e.target.value)}>
              {(['morning', 'lunch', 'evening', 'custom'] as const).map((l) => (
                <option key={l} value={l}>
                  {t(labelKey[l])}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('from')}>
            <Input type="time" value={start} onChange={(e) => setStart(e.target.value)} dir="ltr" />
          </Field>
          {kind === 'break' ? (
            <Field label={t('to')}>
              <Input type="time" value={end} onChange={(e) => setEnd(e.target.value)} dir="ltr" />
            </Field>
          ) : (
            <div className="self-end pb-3 text-sm font-bold text-zinc-500">→ {t('closeTime')}</div>
          )}
        </div>
        {kind === 'away' && (
          <p className="text-xs text-zinc-500">
            <Ico name="stopwatch" /> {alamiConfig.timing.awayBufferMinutes} {t('minutes')} buffer
          </p>
        )}
        <div>
          <div className="label">
            {t('days')} ({t('everyDay')} = —)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {names.map((n, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setDays((d) => (d.includes(i) ? d.filter((x) => x !== i) : [...d, i]))}
                className={cx('min-h-11 rounded-xl border px-3 text-sm font-bold', days.includes(i) ? 'border-brand-500 bg-brand-500 text-zinc-950' : 'border-zinc-300 dark:border-zinc-700')}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="label">{t('applyFrom')}</div>
          <div className="grid grid-cols-2 gap-2">
            {[false, true].map((v) => (
              <button
                key={String(v)}
                type="button"
                onClick={() => setApplyToday(v)}
                className={cx('min-h-12 rounded-xl border-2 py-2 text-base font-bold', applyToday === v ? 'border-brand-500 bg-brand-500/15' : 'border-zinc-300 dark:border-zinc-700')}
              >
                {v ? t('effectiveToday') : t('effectiveTomorrow')}
              </button>
            ))}
          </div>
          {applyToday && <p className="mt-1 text-xs text-amber-600"><Ico name="info" /> {t('breakConflict')}</p>}
        </div>
        <Button
          className="w-full"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const ok = await onSubmit({ kind: kind === 'away' ? 'away_until_close' : 'break', label, start, end, days, applyToday }).then(() => true, () => false);
            setBusy(false);
            return ok;
          }}
        >
          {t('save')}
        </Button>
      </div>
    </Modal>
  );
}

function DayOffModal({ open, value, onClose, onSubmit }: { open: boolean; value?: DayOff | null; onClose: () => void; onSubmit: Submit }) {
  const { t } = usePrefs();
  const tmr = addDays(localDate(), 1);
  const [start, setStart] = useState(value?.start_date ?? tmr);
  const [end, setEnd] = useState(value?.end_date ?? tmr);
  const [reason, setReason] = useState(value?.reason ?? '');
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title={value ? t('editDayOff') : t('addDayOff')}>
      <div className="space-y-3">
        <p className="text-xs text-zinc-500">{t('dayOffHint')}</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('from')}>
            <Input type="date" value={start} min={localDate()} onChange={(e) => (setStart(e.target.value), e.target.value > end && setEnd(e.target.value))} dir="ltr" />
          </Field>
          <Field label={t('to')}>
            <Input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} dir="ltr" />
          </Field>
        </div>
        <Field label={`${t('reason')} (${t('optional')})`}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={120} />
        </Field>
        <Button
          className="w-full"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const ok = await onSubmit({ start, end, reason }).then(() => true, () => false);
            setBusy(false);
            return ok;
          }}
        >
          {t('save')}
        </Button>
      </div>
    </Modal>
  );
}

const QUICK_EXPENSES = [
  ['supplies', 'scissors'],
  ['drinks', 'coffee'],
  ['cleaning', 'droplet'],
  ['other', 'cart'],
] as const;

/** Amount → what for → who paid. The description is optional (the category is used). */
function ExpenseModal({ open, onClose, onSubmit }: { open: boolean; onClose: () => void; onSubmit: Submit }) {
  const { t } = usePrefs();
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('supplies');
  const [paidBy, setPaidBy] = useState('shop_cash');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setDescription('');
      setAmount('');
    }
  }, [open]);
  const pick = (on: boolean) =>
    cx('flex min-h-16 items-center justify-center gap-2 rounded-2xl px-3 text-base font-bold', on ? 'bg-brand-500 text-zinc-950' : 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200');
  return (
    <Modal open={open} onClose={onClose} title={t('addExpense')}>
      <div className="space-y-5">
        <Field label={`${t('amount')} (DH)`}>
          <Input type="number" inputMode="decimal" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} dir="ltr" className="min-h-16 text-center text-3xl font-black" />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          {QUICK_EXPENSES.map(([c, icon]) => (
            <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={pick(category === c)}>
              <Ico name={icon} size={20} /> {t(catKey[c])}
            </button>
          ))}
        </div>
        <div>
          <div className="label">{t('paidBy')}</div>
          <div className="grid grid-cols-2 gap-2">
            {(['shop_cash', 'barber_pocket'] as const).map((p) => (
              <button key={p} type="button" aria-pressed={paidBy === p} onClick={() => setPaidBy(p)} className={pick(paidBy === p)}>
                {t(p === 'shop_cash' ? 'paidShopCash' : 'paidBarberPocket')}
              </button>
            ))}
          </div>
        </div>
        <Field label={`${t('description')} (${t('optional')})`}>
          <Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={120} />
        </Field>
        <Button
          size="lg"
          className="w-full"
          disabled={busy || !(Number(amount) > 0)}
          onClick={async () => {
            setBusy(true);
            const ok = await onSubmit({ description: description.trim() || t(catKey[category]), amount: Number(amount), category, paidBy }).then(() => true, () => false);
            setBusy(false);
            return ok;
          }}
        >
          {t('save')}
        </Button>
      </div>
    </Modal>
  );
}
