'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { TopBar } from '@/components/TopBar';
import { usePrefs } from '@/components/Providers';
import { NetworkBanner } from '@/components/NetworkBanner';
import { QueueTimeline } from '@/components/QueueTimeline';
import { ActionButton, Badge, Button, Card, Modal, Spinner } from '@/components/ui';
import { useLiveData, useNow } from '@/lib/hooks';
import { alamiConfig } from '@/config/alami.config';
import { FreshNotice } from '@/components/FreshNotice';
import { DeviceLockGate } from '@/components/DeviceLock';
import { disableLock } from '@/lib/deviceLock';
import { NotifyPrompt } from '@/components/Notifications';
import type { PushRole } from '@/lib/push';
import { apiPost } from '@/lib/api';
import { addMyTicket, removeMyTicket, setTicketActive } from '@/lib/myTickets';
import { businessDate, dowOf, fmtTime } from '@/lib/time';
import { dayNames } from '@/config/i18n';
import { cx, money } from '@/lib/format';
import type { PublicBarberDay, ServiceBubble, TicketStatus } from '@/lib/types';
import type { I18nKey } from '@/config/i18n';
import { Ico, serviceIcon } from '@/components/Icon';
import { AddToCalendarPill } from '@/components/AddToCalendar';
import { GamesPanel, LoyaltyPanel, type LoyaltyInfo, type PublicGame } from '@/components/customer/Fun';
import { ComplaintButton } from '@/components/customer/Complaint';
import { CoinsPill, rememberWalletTicket } from '@/components/customer/Store';
import type { CalEvent } from '@/lib/calendar';

interface TicketData {
  serverNow: number;
  graceMinutes: number;
  ticket: {
    id: string;
    code: string;
    number: number;
    name: string;
    status: TicketStatus;
    service_date: string;
    is_booking: boolean;
    is_walk_in: boolean;
    requested_slot_at: string | null;
    base_estimated_at: string | null;
    called_at: string | null;
    duration_minutes: number;
    expected_price: number;
    services: ServiceBubble[];
    offer: { title_darja: string; title_ar: string; price: number } | null;
    request_note?: string | null;
  };
  loyalty?: LoyaltyInfo;
  games?: PublicGame[];
  est: { startAt: number; endAt: number; earlyAt: number; position: number } | null;
  complaint?: { can: boolean; opensAt: number | null; sent: boolean; status?: 'review' | 'resolved' | null } | null;
  peopleAhead: number;
  barber: { id: string; display_name: string; chair_number: number; chair_status: string };
  branch: { name: string; slug: string; address: string | null; location_url: string | null };
  day: PublicBarberDay;
  others: { id: string; display_name: string; waitingCount: number; nextFreeAt: number }[];
}

const statusKey: Record<TicketStatus, I18nKey> = {
  requested: 'statusRequested',
  waiting: 'statusWaiting',
  called: 'statusCalled',
  in_service: 'statusInService',
  done: 'statusDone',
  cancelled: 'statusCancelled',
  no_show: 'statusNoShow',
  rejected: 'statusRejected',
};

export default function TicketPage() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const { t, lang, errText, toast } = usePrefs();
  const live = useLiveData<TicketData>(`/api/public/tickets/${code}`, {
    snapshotKey: `ticket-${code}`,
    cooldownSec: alamiConfig.timing.customerLockSeconds, // refresh button locked 30 s (survives reloads)
    manualOnly: true, // cached state until the client taps refresh…
  });
  const now = useNow(15_000);
  const [url, setUrl] = useState('');
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const d = live.data;

  useEffect(() => setUrl(window.location.href), []);
  const active = !!d && ['requested', 'waiting', 'called', 'in_service'].includes(d.ticket.status);
  const requested = d?.ticket.status === 'requested';
  const canChange = d && ['waiting', 'called'].includes(d.ticket.status);
  // just taken (from the salon page): the calendar pill counts down 5 s
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('new') === '1') {
      setFresh(true);
      window.history.replaceState(window.history.state, '', window.location.pathname);
    }
  }, []);
  // Alerts are bound to this ticket only while it is active (called / you're next / removed).
  const customerPush = useMemo<PushRole | undefined>(() => (active && d ? { role: 'customer', ticketCode: d.ticket.code } : undefined), [active, d?.ticket.code]);

  // "أضف في التقويم": exact computed time + salon, barber, chosen services / offer
  const calEvent = useMemo<CalEvent | null>(() => {
    if (!d || !d.est || !['waiting', 'called'].includes(d.ticket.status)) return null;
    const tk = d.ticket;
    const what = [
      tk.offer ? (lang === 'ar' ? tk.offer.title_ar : tk.offer.title_darja) : '',
      ...tk.services.map((s) => (lang === 'ar' ? s.name_ar : s.name_darja)),
    ].filter(Boolean);
    const start = d.est.startAt;
    return {
      uid: `ticket-${tk.code}`,
      title: t('calendarTitle', { n: tk.number, s: d.branch.name }),
      start,
      end: start + Math.max(10, tk.duration_minutes) * 60_000,
      details: [
        `${t('barber')}: ${d.barber.display_name} (${t('chair', { n: d.barber.chair_number })})`,
        what.length ? `${t('services')}: ${what.join(' + ')}` : '',
        `${t('yourTicket')}: #${tk.number} (${tk.code})`,
        t('calendarNote'),
      ]
        .filter(Boolean)
        .join('\n'),
      location: [d.branch.name, d.branch.address].filter(Boolean).join('، '),
      url: typeof window !== 'undefined' ? window.location.href : undefined,
      alarmMinutes: 30,
    };
  }, [d, lang, t]);

  // persisted customer session: this ticket (with a phone) unlocks the coins + store on this device
  useEffect(() => {
    if (d?.loyalty?.hasPhone) rememberWalletTicket(d.ticket.code);
  }, [d?.loyalty?.hasPhone, d?.ticket.code]);

  // Lock: remember the ticket as active on this device; release it once finished.
  useEffect(() => {
    if (d) addMyTicket({ code: d.ticket.code, slug: d.branch.slug, active });
  }, [d, active]);
  useEffect(() => {
    if (live.error?.code === 'NOT_FOUND') removeMyTicket(code);
  }, [live.error, code]);

  // Ticket finished / expired → the customer lock is no longer needed on this device.
  useEffect(() => {
    if (d && !active) disableLock('customer');
  }, [d, active]);

  // While active, the back button cannot leave the ticket screen.
  useEffect(() => {
    if (!active) return;
    history.pushState(null, '', location.href);
    const stay = () => history.pushState(null, '', location.href);
    window.addEventListener('popstate', stay);
    return () => window.removeEventListener('popstate', stay);
  }, [active]);

  async function leave() {
    if (busy) return;
    setBusy(true);
    try {
      await apiPost(`/api/public/tickets/${code}`, { action: 'cancel' });
      setTicketActive(code, false);
      toast(t('done'));
      setConfirmLeave(false);
      live.reload();
    } catch (e) {
      toast(errText(e), 'err');
    } finally {
      setBusy(false);
    }
  }

  async function switchTo(barberId: string) {
    if (busy) return;
    setBusy(true);
    try {
      const r = await apiPost<{ code: string }>(`/api/public/tickets/${code}`, { action: 'switch', barberId });
      removeMyTicket(code);
      if (d) addMyTicket({ code: r.code, slug: d.branch.slug, active: true });
      router.replace(`/ticket/${r.code}`);
    } catch (e) {
      toast(errText(e), 'err');
    } finally {
      setBusy(false);
    }
  }

  // Called + grace over → fetch once: the server expires the ticket and this device gets unlocked.
  const graceEnd = d?.ticket.status === 'called' && d.ticket.called_at ? new Date(d.ticket.called_at).getTime() + d.graceMinutes * 60_000 : 0;
  const reloadLive = live.reload;
  useEffect(() => {
    if (!graceEnd) return;
    const id = setTimeout(reloadLive, Math.max(graceEnd - Date.now() + 2000, 1500));
    return () => clearTimeout(id);
  }, [graceEnd, reloadLive]);

  const graceLeft =
    d?.ticket.status === 'called' && d.ticket.called_at
      ? Math.max(0, Math.ceil((new Date(d.ticket.called_at).getTime() + d.graceMinutes * 60_000 - now) / 60_000))
      : null;

  return (
    <>
      {/* customer lock: only while this ticket is active, and only if the customer enabled it */}
      {active && <DeviceLockGate scope="customer" onFallback={() => undefined} />}
      <TopBar title={d?.branch.name} push={customerPush} lockScope={active ? 'customer' : undefined}>
        <CoinsPill />
      </TopBar>
      <main className="mx-auto max-w-xl space-y-4 px-4 pb-64 pt-5">
        <NetworkBanner variant="client" offline={live.offline} onRetry={live.refresh} cooldownLeft={live.cooldownLeft} />
        {!live.offline && <FreshNotice freshAt={live.freshAt} fetchedAt={live.fetchedAt} cooldownLeft={live.cooldownLeft} onRefresh={live.refresh} />}
        {customerPush && <NotifyPrompt target={customerPush} />}
        {live.error && <Card className="text-center font-bold text-red-600">{errText(live.error)}</Card>}
        {!d && live.loading && <Spinner />}

        {d && (
          <>
            <Card className="relative overflow-hidden text-center">
              <div className="text-sm font-bold text-zinc-500">{requested || d.ticket.status === 'rejected' ? t('yourRequest') : t('yourTicket')}</div>
              <div className="num anim-pop my-1 text-7xl font-black text-brand-600 dark:text-brand-400">
                {requested ? <Ico name="hourglass" size={56} /> : d.ticket.status === 'rejected' ? <Ico name="x" size={56} /> : d.ticket.number}
              </div>
              <div className="text-lg font-extrabold">{d.ticket.name}</div>
              <div className="mt-1 text-sm text-zinc-500">
                <Ico name="chair" /> {d.barber.display_name} · {t('chair', { n: d.barber.chair_number })}
              </div>
              <div
                className={cx(
                  'mx-auto mt-3 inline-block rounded-full px-4 py-1.5 text-sm font-black',
                  d.ticket.status === 'called' && 'animate-pulse bg-brand-500 text-zinc-950',
                  d.ticket.status === 'in_service' && 'bg-emerald-600 text-white',
                  d.ticket.status === 'waiting' && 'bg-zinc-200 dark:bg-zinc-800',
                  d.ticket.status === 'requested' && 'animate-pulse bg-violet-500/20 text-violet-700 dark:text-violet-300',
                  ['done'].includes(d.ticket.status) && 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
                  ['cancelled', 'no_show', 'rejected'].includes(d.ticket.status) && 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
                )}
              >
                {t(statusKey[d.ticket.status])}
              </div>
              {d.ticket.status === 'rejected' && (
                <p className="mx-auto mt-2 max-w-sm text-sm font-semibold text-red-600 dark:text-red-400">{t('requestRejectedNote')}</p>
              )}
              {requested && (
                <p className="mx-auto mt-2 max-w-sm text-sm font-semibold text-zinc-600 dark:text-zinc-300">
                  {t('requestWaitingNote', { d: d.ticket.service_date })}
                </p>
              )}
              {d.loyalty?.reward && (
                <div className="mt-3 flex justify-center">
                  <span className="reward-fire inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-black text-white">
                    <Ico name="trophy" /> {t('youWon')}: {d.loyalty.reward.label}
                  </span>
                </div>
              )}
              {d.ticket.status === 'no_show' && (
                <p className="mt-2 text-sm font-bold text-red-600 dark:text-red-400">
                  <Ico name="hourglass" /> {t('graceExpiredNotice')}
                </p>
              )}
              {graceLeft !== null && (
                <p className="mt-2 text-sm font-bold text-red-600 dark:text-red-400"><Ico name="hourglass" /> {t('graceWarning', { n: graceLeft })}</p>
              )}
              <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                {d.ticket.offer ? (
                  <Badge tone="amber"><Ico name="gift" /> {lang === 'ar' ? d.ticket.offer.title_ar : d.ticket.offer.title_darja}</Badge>
                ) : (
                  d.ticket.services.map((s) => (
                    <Badge key={s.id}>
                      <Ico name={serviceIcon(s.emoji)} /> {lang === 'ar' ? s.name_ar : s.name_darja}
                    </Badge>
                  ))
                )}
                <Badge tone="zinc">{money(d.ticket.expected_price)}</Badge>
              </div>
            </Card>

            {d.ticket.is_booking && (
              <Card className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold"><Ico name="calendar" /> {t('slot')}</span>
                  <span className="num text-xl font-black">
                    {d.ticket.service_date} · ~{fmtTime(d.ticket.requested_slot_at)}
                  </span>
                </div>
                {/* the day changes at 00:00: say clearly whether this is today or tomorrow */}
                <p className="rounded-xl bg-violet-500/10 p-2 text-sm font-black text-violet-700 dark:text-violet-300">
                  <Ico name="calendar" />{' '}
                  {d.ticket.service_date > businessDate()
                    ? t('bookingIsTomorrow', { d: `${dayNames(lang)[dowOf(d.ticket.service_date)]} ${d.ticket.service_date.slice(8, 10)}/${d.ticket.service_date.slice(5, 7)}` })
                    : t('bookingIsToday', { d: `${dayNames(lang)[dowOf(d.ticket.service_date)]} ${d.ticket.service_date.slice(8, 10)}/${d.ticket.service_date.slice(5, 7)}` })}
                </p>
                <p className="text-sm text-amber-700 dark:text-amber-300"><Ico name="warning" /> {t('bookingShiftNotice')}</p>
              </Card>
            )}

            {active && d.est && (
              <div className="grid grid-cols-3 gap-2">
                <EstBox label={t('baseEstimate')} value={fmtTime(d.ticket.base_estimated_at)} />
                <EstBox label={t('liveEstimate')} value={fmtTime(d.ticket.status === 'in_service' ? d.est.endAt : d.est.startAt)} strong />
                <EstBox label={t('earlyPossible')} icon="bolt" value={fmtTime(d.est.earlyAt)} />
              </div>
            )}
            {active && d.est && d.ticket.status !== 'in_service' && (
              <p className="text-center text-xs text-zinc-500">
                <Ico name="people" /> {t('peopleAhead', { n: d.peopleAhead })} · <Ico name="bolt" /> {t('earlyHint')}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2">
              
              {requested && (
                <Button variant="danger" onClick={() => setConfirmLeave(true)} disabled={live.offline || busy}>
                  <Ico name="x" /> {t('cancelRequest')}
                </Button>
              )}
              {/* complaint about the barber: opens 10 minutes before the turn */}
              {d.complaint?.can && (
                <ComplaintButton
                  code={d.ticket.code}
                  barberName={d.barber.display_name}
                  opensAt={d.complaint.opensAt}
                  sent={d.complaint.sent}
                  status={d.complaint.status}
                  onSent={live.reload}
                  disabled={live.offline}
                />
              )}
              {canChange && (
                <>
                  {d.others.length > 0 && (
                    <Button variant="soft" onClick={() => setSwitchOpen(true)} disabled={live.offline || busy}>
                      <Ico name="switch" /> {t('switchBarber')}
                    </Button>
                  )}
                  <Button variant="danger" onClick={() => setConfirmLeave(true)} disabled={live.offline || busy}>
                    <Ico name="door" /> {t('leaveQueue')}
                  </Button>
                </>
              )}
            </div>

            {d.games && d.games.length > 0 && <GamesPanel code={d.ticket.code} games={d.games} onPlayed={live.reload} />}
            {d.loyalty && <LoyaltyPanel code={d.ticket.code} info={d.loyalty} onChange={live.reload} />}

            {active && !requested && (
              <Card>
                <h3 className="mb-3 font-extrabold">{t('timeline')}</h3>
                <QueueTimeline queue={d.day.queue} blocks={d.day.blocks} highlightId={d.ticket.id} closeAt={d.day.closeAt} />
              </Card>
            )}

            <Card className="flex flex-col items-center gap-2">
              <div className="rounded-xl bg-white p-3">{url && <QRCodeSVG value={url} size={160} />}</div>
              <div className="text-sm font-semibold text-zinc-500">{t('scanToFollow')}</div>
              <div className="num font-mono text-lg font-black tracking-widest">{d.ticket.code}</div>
              {typeof navigator !== 'undefined' && 'share' in navigator && (
                <Button variant="ghost" size="sm" onClick={() => navigator.share({ title: t('yourTicket'), url }).catch(() => {})}>
                  <Ico name="share" /> {t('shareTicket')}
                </Button>
              )}
            </Card>

            {active ? (
              <p className="flex items-center justify-center gap-1.5 text-center text-xs text-zinc-500">
                <Ico name="lock" size={12} /> {t('lockedNotice')}
              </p>
            ) : (
              <div className="text-center">
                <Link href={`/salon/${d.branch.slug}`}>
                  <Button>
                    <Ico name="ticket" /> {t('takeNewTicket')}
                  </Button>
                </Link>
              </div>
            )}
          </>
        )}
      </main>

      {/* Right after taking a turn: hand the appointment to the phone's calendar (no login) */}
      {d && (
        <AddToCalendarPill
          code={d.ticket.code}
          event={calEvent}
          countdown={fresh}
          details={{ number: d.ticket.number, salon: d.branch.name, barber: `${d.barber.display_name} · ${t('chair', { n: d.barber.chair_number })}`, date: d.ticket.service_date }}
        />
      )}

      <Modal open={confirmLeave} onClose={() => setConfirmLeave(false)} title={t('leaveQueue')} locked={busy}>
        <p className="mb-4">{t('leaveConfirm')}</p>
        <div className="flex gap-2">
          <Button variant="danger" className="flex-1" onClick={leave} loading={busy}>
            {busy ? t('processing') : t('confirm')}
          </Button>
          <Button variant="ghost" className="flex-1" onClick={() => setConfirmLeave(false)} disabled={busy}>
            {t('cancel')}
          </Button>
        </div>
      </Modal>

      <Modal open={switchOpen} onClose={() => setSwitchOpen(false)} title={t('switchBarber')} locked={busy}>
        <p className="mb-3 text-sm text-zinc-500">{t('switchNote')}</p>
        <div className="space-y-2">
          {d?.others.map((o) => (
            <button
              key={o.id}
              disabled={busy}
              onClick={() => switchTo(o.id)}
              className="flex w-full items-center justify-between rounded-xl border border-zinc-300 p-3 font-bold hover:border-brand-500 dark:border-zinc-700"
            >
              <span><Ico name="chair" /> {o.display_name}</span>
              <span className="text-sm text-zinc-500">
                <Ico name="people" /> {o.waitingCount} · {t('nextFreeAt', { t: fmtTime(o.nextFreeAt) })}
              </span>
            </button>
          ))}
        </div>
      </Modal>
    </>
  );
}

function EstBox({ label, value, strong, icon }: { label: string; value: string; strong?: boolean; icon?: 'bolt' | 'clock' }) {
  return (
    <div className={cx('rounded-2xl border p-3 text-center', strong ? 'border-brand-500 bg-brand-500/10' : 'border-zinc-200 dark:border-zinc-800')}>
      <div className="flex items-center justify-center gap-1 text-[11px] font-bold text-zinc-500">{icon && <Ico name={icon} size={11} className="text-brand-500" />}{label}</div>
      <div className="num mt-1 text-2xl font-black">{value}</div>
      <div className="text-[10px] text-zinc-500">~</div>
    </div>
  );
}
