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
import { ActionButton, Badge, Button, Card, Field, Input, Modal, Select, Spinner, Stat, Toggle } from '@/components/ui';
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
import { BottomNav, useHashTab } from '@/components/BottomNav';
import { NotifyPrompt } from '@/components/Notifications';
import { DeviceLockGate } from '@/components/DeviceLock';
import { playSound, soundForMovement, useStaffSounds } from '@/lib/sounds';
import type { PushRole } from '@/lib/push';
import { exitWorkMode, forgetBarber } from '@/lib/workMode';
import { RedeemCodeEntry } from '@/components/customer/Store';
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
  headId: string | null;
  /** after-hours requests waiting for approval */
  requests?: QueueTicket[];
  /** tomorrow's ordered customers */
  tomorrow?: TomorrowData;
}

const TAB_IDS = ['queue', 'wallet', 'schedule', 'expenses', 'qr'] as const;
type Tab = (typeof TAB_IDS)[number];
const TABS: { id: Tab; icon: IconName; tone: Tone; label: I18nKey }[] = [
  { id: 'queue', icon: 'people', tone: 'amber', label: 'tabQueue' },
  { id: 'wallet', icon: 'wallet', tone: 'green', label: 'tabWallet' },
  { id: 'schedule', icon: 'clock', tone: 'sky', label: 'tabSchedule' },
  { id: 'expenses', icon: 'cart', tone: 'violet', label: 'tabExpenses' },
  { id: 'qr', icon: 'qr', tone: 'zinc', label: 'tabMyQr' },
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
const ledgerKey: Record<string, I18nKey> = {
  service: 'ledgerService',
  deduction: 'deduction',
  full_payout: 'fullWithdrawal',
  partial_payout: 'customAmount',
  rollover_save: 'saveRollover',
  rollover_release: 'releaseSavings',
  bonus: 'bonus',
  reimbursement: 'reimbursed',
  credit_hold: 'ledgerCreditHold',
  credit_paid: 'ledgerCreditPaid',
};

export default function BarberDashboard() {
  const router = useRouter();
  const { t, lang, errText, toast, ask } = usePrefs();
  const live = useLiveData<MeData>('/api/barber/me', {
    snapshotKey: 'barber-me',
    cooldownSec: alamiConfig.timing.ownerLockSeconds, // staff: 20 s lock
    manualOnly: true, // the barber taps refresh any time (alerts arrive by push)…
  });
  useEffect(() => {
    if (live.data) markStaffDevice('barber'); // signed in on this device → home keeps a way back
  }, [live.data]);
  const d = live.data;
  const now = useNow(15_000);
  const [tab, setTab] = useHashTab<Tab>(TAB_IDS, 'queue');
  // Balance privacy: hidden until the barber taps the eye again (persisted per device).
  const [hideBalance, setHideBalance] = useState(false);
  useEffect(() => setHideBalance(localStorage.getItem(HIDE_BALANCE_KEY) === '1'), []);
  const toggleHidden = () =>
    setHideBalance((h) => {
      localStorage.setItem(HIDE_BALANCE_KEY, h ? '0' : '1');
      return !h;
    });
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
          <NetworkBanner variant="staff" offline={live.offline} onRetry={live.refresh} cooldownLeft={live.cooldownLeft} />
          {live.error && live.error.code !== 'UNAUTHORIZED' ? <Card className="text-red-600">{errText(live.error)}</Card> : <Spinner />}
        </main>
      </>
    );
  }

  const b = d.barber;
  const callBlock = d.serveBlock?.call ?? null;
  const head = d.headId ? d.tickets.find((x) => x.id === d.headId) : undefined;
  const inService = d.tickets.some((x) => x.status === 'in_service');
  const earnedToday = sum(d.transactions, (x) => x.payout);
  const negative = b.wallet_balance < 0;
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
        {/* Privacy eye: hide/show the balance (remembered on this device) */}
        <button
          onClick={toggleHidden}
          aria-label={hideBalance ? t('showBalance') : t('hideBalance')}
          title={hideBalance ? t('showBalance') : t('hideBalance')}
          aria-pressed={hideBalance}
          className="btn3d btn3d-soft flex h-9 w-9 items-center justify-center rounded-xl"
        >
          <Ico name={hideBalance ? 'hidden' : 'eye'} size={16} />
        </button>
        {/* Bank-style balance pill: just the number + DH, opens the wallet */}
        <button
          onClick={() => setTab('wallet')}
          aria-label={t('balance')}
          title={t('balance')}
          className={cx('btn3d balance-pill num h-9 rounded-xl px-3 text-sm font-black', negative ? 'balance-pill-neg' : 'balance-pill-pos')}
        >
          {mask(money(b.wallet_balance))}
        </button>
      </TopBar>
      <main className="mx-auto max-w-3xl space-y-4 px-4 pb-28 pt-4">
        <NetworkBanner variant="staff" offline={live.offline} fromCache={live.fromCache} onRetry={live.refresh} cooldownLeft={live.cooldownLeft} />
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
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <LiveStatusBadge b={d.day} />
              </div>
            </div>
            <RefreshButton onClick={live.refresh} left={live.cooldownLeft} since={live.fetchedAt} small />
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(['available', 'on_break', 'closed'] as ChairStatus[]).map((s) => (
              <ActionButton
                key={s}
                disabled={b.chair_status === s || (s !== 'available' && inService) || (s === 'available' && !!d.dayOff)}
                onClick={() => tryAct({ type: 'chair_status', status: s }, { queueable: true })}
                className={cx(
                  'btn3d inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-black',
                  b.chair_status === s ? (s === 'available' ? 'btn3d-success' : s === 'on_break' ? 'btn3d-primary' : 'btn3d-danger') : 'btn3d-soft',
                )}
              >
                <Ico name={s === 'available' ? 'chair' : s === 'on_break' ? 'coffee' : 'lock'} />
                {s === 'available' ? t('chairAvailable') : s === 'on_break' ? t('chairOnBreak') : t('chairClosed')}
              </ActionButton>
            ))}
          </div>
          <Toggle checked={b.is_present_today} onChange={(v) => tryAct({ type: 'set_present', present: v }, { queueable: true })} label={t('presentToday')} />
        </Card>

        {d.dayOff && (
          <Card className="flex items-center gap-3 border-amber-500 bg-amber-50 dark:bg-amber-500/10">
            <Icon3D name="vacation" size="sm" tone="sky" />
            <span className="flex-1 font-bold">
              {t('daysOff')}: <span className="num">{d.dayOff.start_date} → {d.dayOff.end_date}</span>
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

        <DayIndicator />

        {/* ------------------------------------------------------------ QUEUE */}
        {tab === 'queue' && (
          <>

            <Card className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="flex flex-1 items-center gap-2 text-lg font-extrabold">
                  <Icon3D name="people" size="sm" /> {t('myQueue')} <Badge tone="amber">{d.day.waitingCount}</Badge>
                </h2>
                <Button variant="soft" size="sm" disabled={!!d.serveBlock?.walkin} onClick={() => setWalkInOpen(true)}>
                  <Ico name="plus" /> {t('addWalkIn')}
                </Button>
                <Button size="sm" disabled={busy || !!callBlock || !head || head.status === 'called'} onClick={() => tryAct({ type: 'call_next' })}>
                  <Ico name="call" /> {t('callNext')}
                </Button>
              </div>

              {/* Grace period chosen by the barber: a called client who doesn't show up expires by itself */}
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="flex items-center gap-1.5 font-bold text-zinc-500">
                  <Ico name="hourglass" size={14} /> {t('graceChoice')}
                </span>
                <div className="flex gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800">
                  {(d.graceOptions ?? [10, 15]).map((m) => (
                    <ActionButton
                      key={m}
                      disabled={d.graceMinutes === m}
                      onClick={() => tryAct({ type: 'set_grace', minutes: m })}
                      className={cx(
                        'num rounded-lg px-3 py-1 text-xs font-black',
                        d.graceMinutes === m ? 'btn3d-soft-active !cursor-default !opacity-100' : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white',
                      )}
                    >
                      {m} {t('minShort')}
                    </ActionButton>
                  ))}
                </div>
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
                              <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2 py-0.5 text-[11px] font-black text-violet-700 dark:text-violet-300">
                                <Ico name="gift" size={11} /> {lang === 'ar' ? offerById.get(tk.offer_id)!.title_ar : offerById.get(tk.offer_id)!.title_darja}
                              </span>
                            )}
                            {tk.service_ids.map((sid) => {
                              const s = svcById.get(sid);
                              return s ? (
                                <span key={sid} className="inline-flex items-center gap-1 rounded-full bg-brand-500/15 px-2 py-0.5 text-[11px] font-black text-brand-800 dark:text-brand-200">
                                  <Ico name={serviceIcon(s.emoji)} size={11} /> {lang === 'ar' ? s.name_ar : s.name_darja}
                                </span>
                              ) : null;
                            })}
                            {!tk.offer_id && tk.service_ids.length === 0 && <span className="text-[11px] text-zinc-400">{t('noServicesChosen')}</span>}
                          </div>
                          <div className="text-xs text-zinc-500">
                            ~{tk.duration_minutes} {t('minShort')} · {money(tk.expected_price)}
                            {tk.client_phone && (
                              <>
                                <a href={`tel:${tk.client_phone}`} className="ms-2 underline" dir="ltr">
                                  {tk.client_phone}
                                </a>{' '}
                                <WhatsAppButton
                                  phone={tk.client_phone}
                                  text={t('waReminderText', { n: tk.client_name, q: tk.queue_number, t: fmtTime(q.startAt), s: d.branch.name })}
                                />
                              </>
                            )}
                          </div>
                        </div>
                        <div className="text-end">
                          <div className="num text-lg font-black">{fmtTime(tk.status === 'in_service' ? q.endAt : q.startAt)}</div>
                          <button
                            onClick={() => setQrT({ code: tk.ticket_code, number: tk.queue_number, name: tk.client_name })}
                            className="inline-flex items-center gap-1 text-xs font-bold text-brand-600 dark:text-brand-400"
                          >
                            <Ico name="qr" size={12} /> QR
                          </button>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {/* Strictly sequential: only the head of the line can be started */}
                        {tk.id === head?.id && !inService && (
                          <Button size="sm" disabled={busy || !!callBlock} onClick={() => tryAct({ type: 'start', ticketId: tk.id })}>
                            <Ico name="play" /> {t('startNext')}
                          </Button>
                        )}
                        {tk.status === 'in_service' && (
                          <Button size="sm" variant="success" disabled={busy} onClick={() => setCompleteT(tk)}>
                            <Ico name="check" /> {t('complete')}
                          </Button>
                        )}
                        {tk.status === 'called' && graceLeft !== null && (
                          <Button size="sm" variant="ghost" disabled={busy || graceLeft > 0} onClick={() => tryAct({ type: 'no_show', ticketId: tk.id })}>
                            <Ico name="skip" /> {graceLeft > 0 ? t('graceLeft', { n: graceLeft }) : t('skipNoShow')}
                          </Button>
                        )}
                        {tk.status !== 'in_service' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="ms-auto text-red-600"
                            disabled={busy}
                            onClick={async () => (await ask({ message: `${tk.queue_number} · ${tk.client_name} — ${t('confirmDeleteTicket')}`, danger: true, confirmLabel: t('delete') })) && tryAct({ type: 'cancel_ticket', ticketId: tk.id })}
                          >
                            <Ico name="x" />
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>

            <Card>
              <h2 className="mb-3 flex items-center gap-2 text-lg font-extrabold">
                <Icon3D name="clock" size="sm" tone="sky" /> {t('timeline')}
              </h2>
              <QueueTimeline queue={d.day.queue} blocks={d.day.blocks} names={d.names} closeAt={d.day.closeAt} />
            </Card>

            {d.tomorrow && <TomorrowCard data={d.tomorrow} services={d.services} offers={d.offers} onAdd={() => setBookOpen(true)} />}
          </>
        )}

        {/* ------------------------------------------------------------ WALLET */}
        {tab === 'wallet' && (
          <>
            {/* credits ("نوار"): services done, not paid yet – not cash until settled */}
            {d.credits && d.credits.length > 0 && (
              <CreditsCard rows={d.credits} onSettle={(id) => tryAct({ type: 'settle_credit', txId: id }, { okMsg: t('creditSettledOk') })} />
            )}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Stat
                label={negative ? `${t('balance')} (${t('negativeBalance')})` : t('balance')}
                value={mask(money(b.wallet_balance))}
                tone={negative ? 'red' : 'green'}
              />
              <Stat label={t('earningsToday')} value={mask(money(earnedToday))} tone="amber" />
              <Stat label={t('savings')} value={mask(money(b.saved_rollover_balance))} />
            </div>
            {negative && (
              <p className="flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400">
                <Ico name="regenerate" /> {t('debtRecovering')}
              </p>
            )}

            <Card>
              <h2 className="mb-3 flex items-center gap-2 text-lg font-extrabold">
                <Icon3D name="scissors" size="sm" /> {t('todaysWork')} <Badge>{t('services_count', { n: d.transactions.length })}</Badge>
              </h2>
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
            </Card>

            <Card>
              <h2 className="mb-2 flex items-center gap-2 text-lg font-extrabold">
                <Icon3D name="ledger" size="sm" tone="green" /> {t('ledger')}
              </h2>
              <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
                {d.ledger.map((x) => (
                  <li key={x.id} className="flex items-center gap-2 py-1.5">
                    <span className="num text-xs text-zinc-500">{x.business_date}</span>
                    <span className="flex-1 truncate">
                      {ledgerKey[x.type] ? t(ledgerKey[x.type]) : x.type} {x.reason && `· ${x.reason}`}
                    </span>
                    <span className={cx('num font-bold', x.amount < 0 ? 'text-red-600' : 'text-emerald-600')}>{mask(money(x.amount))}</span>
                    <span className="num w-20 text-end text-xs text-zinc-500">{mask(money(x.balance_after))}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </>
        )}

        {/* ------------------------------------------------------------ SCHEDULE */}
        {tab === 'schedule' && (
          <>
            <Card className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="flex flex-1 items-center gap-2 text-lg font-extrabold">
                  <Icon3D name="coffee" size="sm" tone="sky" /> {t('breaksSchedule')}
                </h2>
                <Button size="sm" variant="soft" onClick={() => setBreakOpen('break')}>
                  <Ico name="plus" /> {t('addBreak')}
                </Button>
                <Button size="sm" variant="soft" onClick={() => setBreakOpen('away')}>
                  <Ico name="door" /> {t('setAway')}
                </Button>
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
            </Card>

            <Card className="space-y-3">
              <div className="flex items-center gap-2">
                <h2 className="flex flex-1 items-center gap-2 text-lg font-extrabold">
                  <Icon3D name="vacation" size="sm" tone="violet" /> {t('daysOff')}
                </h2>
                <Button size="sm" variant="soft" onClick={() => (setDayOffEdit(null), setDayOffOpen(true))}>
                  <Ico name="plus" /> {t('addDayOff')}
                </Button>
              </div>
              {d.daysOff.length === 0 && <p className="text-sm text-zinc-500">—</p>}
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
            </Card>
          </>
        )}

        {/* ------------------------------------------------------------ EXPENSES */}
        {tab === 'expenses' && (
          <Card className="space-y-3">
            <div className="flex items-center gap-2">
              <h2 className="flex flex-1 items-center gap-2 text-lg font-extrabold">
                <Icon3D name="cart" size="sm" tone="violet" /> {t('sideExpense')}
              </h2>
              <Button size="sm" variant="soft" onClick={() => setExpenseOpen(true)}>
                <Ico name="plus" /> {t('addExpense')}
              </Button>
            </div>
            <p className="text-xs text-zinc-500">{t('sharedExpensesHint')}</p>
            {/* points-store QR: confirm a customer's redemption (books the loyalty expense) */}
            <div className="rounded-2xl bg-zinc-100 p-2.5 dark:bg-zinc-800">
              <div className="mb-1.5 text-xs font-bold text-zinc-500">{t('redeemConfirmTitle')}</div>
              <RedeemCodeEntry />
            </div>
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
          <ProductsWallet balance={d.products.balance} moves={d.products.moves} onMove={(body) => act({ type: 'product_move', ...body }, { okMsg: t('done') })} />
        )}

        {/* ------------------------------------------------------------ MY QR (owner scans it) */}
        {tab === 'qr' && <LedgerQr code={b.barber_qr_code} name={b.display_name} />}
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

/** The barber's OWN ledger QR: the owner scans it to open this barber's wallet. */
function LedgerQr({ code, name }: { code: string; name: string }) {
  const { t } = usePrefs();
  const url = typeof window !== 'undefined' ? `${window.location.origin}/admin/barber/${code}` : '';
  return (
    <Card className="flex flex-col items-center gap-3 text-center">
      <Icon3D name="wallet" tone="green" size="lg" />
      <h2 className="text-xl font-black">{t('myQrTitle')}</h2>
      <div className="text-sm font-bold text-zinc-500">{name}</div>
      <div className="rounded-3xl bg-white p-5 shadow-xl">
        <QRCodeSVG value={url} size={240} />
      </div>
      <p className="max-w-xs text-sm text-zinc-500">{t('myQrHint')}</p>
      <p className="flex items-center gap-1 text-xs text-zinc-400">
        <Ico name="owner" size={12} /> {t('ownerOnly')}
      </p>
    </Card>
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
                className={cx('rounded-lg border px-2 py-1 text-xs font-bold', days.includes(i) ? 'border-brand-500 bg-brand-500 text-zinc-950' : 'border-zinc-300 dark:border-zinc-700')}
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
                className={cx('rounded-xl border-2 py-2 text-sm font-bold', applyToday === v ? 'border-brand-500 bg-brand-500/15' : 'border-zinc-300 dark:border-zinc-700')}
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
  return (
    <Modal open={open} onClose={onClose} title={<><Ico name="cart" /> {t('sideExpense')}</>}>
      <div className="space-y-3">
        <Field label={t('description')}>
          <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="زيزوار، جيل، ما..." maxLength={120} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('amount')}>
            <Input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} dir="ltr" />
          </Field>
          <Field label={t('category')}>
            <Select value={category} onChange={(e) => setCategory(e.target.value)}>
              {alamiConfig.expenses.categories.map((c) => (
                <option key={c} value={c}>
                  {t(catKey[c])}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={t('paidBy')}>
          <Select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
            <option value="shop_cash">{t('paidShopCash')}</option>
            <option value="barber_pocket">{t('paidBarberPocket')}</option>
          </Select>
        </Field>
        <Button
          className="w-full"
          disabled={busy || !description.trim() || !(Number(amount) > 0)}
          onClick={async () => {
            setBusy(true);
            const ok = await onSubmit({ description: description.trim(), amount: Number(amount), category, paidBy }).then(() => true, () => false);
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
