'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { TopBar } from '@/components/TopBar';
import { usePrefs } from '@/components/Providers';
import { NetworkBanner } from '@/components/NetworkBanner';
import { QueueTimeline } from '@/components/QueueTimeline';
import { ServicePicker, type OfferWithFlag } from '@/components/ServicePicker';
import { Badge, Button, Card, Field, Fold, Input, Spinner, Tabs } from '@/components/ui';
import { primeSnapshot, useLiveData, useNow } from '@/lib/hooks';
import { FreshNotice } from '@/components/FreshNotice';
import { apiGet, apiPost } from '@/lib/api';
import { addMyTicket, deviceId, getVisibleTickets, type MyTicket } from '@/lib/myTickets';
import { ApiError } from '@/lib/api';
import { WelcomeAudio } from '@/components/WelcomeAudio';
import { SubmitProgress, type SubmitPhase } from '@/components/SubmitProgress';
import { DayIndicator, LiveStatusBadge, ShopStatus, liveIcon } from '@/components/LiveStatus';
import { SalonGames, type PublicGame } from '@/components/customer/Fun';
import { CoinsPill } from '@/components/customer/Store';
import { fmtTime } from '@/lib/time';
import { cx, money } from '@/lib/format';
import { alamiConfig } from '@/config/alami.config';
import type { PublicBarberDay, ServiceBubble } from '@/lib/types';
import { Ico, Icon3D } from '@/components/Icon';

interface SalonData {
  serverNow: number;
  branch: {
    id: string;
    name: string;
    slug: string;
    address: string | null;
    location_url: string | null;
    phone: string | null;
    open_time: string;
    close_time: string;
    next_day_booking_enabled: boolean;
  };
  services: ServiceBubble[];
  offers: OfferWithFlag[];
  barbers: PublicBarberDay[];
  bookingOpen: boolean;
  tomorrowBarbers: { id: string; display_name: string; chair_number: number }[];
  requestBarbers?: { id: string; display_name: string; chair_number: number }[];
  openNow?: boolean;
  games?: PublicGame[];
  /** owner's switches */
  features?: { points: boolean };
}

export default function SalonPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { t, lang, errText, toast } = usePrefs();
  const live = useLiveData<SalonData>(`/api/public/salon/${slug}`, {
    snapshotKey: `salon-${slug}`,
  });
  const data = live.data;

  const [picked, setMode] = useState<'today' | 'tomorrow' | 'request'>('today');
  // Outside working hours nobody can join the queue: only tomorrow's booking is offered.
  // Computed from the barbers' own hours and the clock, so it flips by itself at opening / closing.
  const now = useNow(30_000);
  const open = !data || (data.barbers.length ? data.barbers.some((b) => now >= b.openAt && now < b.closeAt) : data.openNow !== false);
  const opensToday = data && !open ? Math.min(...data.barbers.filter((b) => b.openAt > now).map((b) => b.openAt)) : Infinity;
  const canBook = !!data?.branch.next_day_booking_enabled;
  const mode = open || !canBook ? picked : 'tomorrow';
  const [note, setNote] = useState('');
  // silent progress while the turn / booking is sent (no sound)
  const [phase, setPhase] = useState<SubmitPhase>('idle');
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  // game prizes saved on this phone: 1 → applied automatically, 2+ → the customer picks one
  const [prizes, setPrizes] = useState<{ id: string; label: string; game: string }[]>([]);
  const [rewardId, setRewardId] = useState<string | null>(null);
  const [barberId, setBarberId] = useState<string | null>(null);
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [offerId, setOfferId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [slots, setSlots] = useState<number[] | null>(null);
  const [slotAt, setSlotAt] = useState<number | null>(null);
  const [mine, setMine] = useState<MyTicket[]>([]);

  useEffect(() => setMine(getVisibleTickets()), [slug]);
  useEffect(() => {
    try {
      setName(localStorage.getItem('alami-client-name') || '');
      setPhone(localStorage.getItem('alami-client-phone') || '');
    } catch {}
  }, []);

  // After the customer picks a barber, glide down to the options that just appeared
  // (otherwise on a phone it looks like nothing happened).
  const optionsRef = useRef<HTMLDivElement>(null);
  const pickedByUser = useRef(false);
  const pickBarber = (id: string) => {
    pickedByUser.current = true;
    setBarberId(id);
  };
  // Scanned from a barber's QR (?b=<barber>): that barber is chosen right away – today when he
  // takes turns now, otherwise a booking for tomorrow (times avoid his rest windows).
  const fromQr = useRef<string | null>(null);
  const qrApplied = useRef(false);
  useEffect(() => {
    if (fromQr.current === null) fromQr.current = new URLSearchParams(window.location.search).get('b') ?? '';
    const want = fromQr.current;
    if (!data || !want || qrApplied.current) return;
    qrApplied.current = true;
    const today = data.barbers.find((x) => x.id === want);
    if (today?.acceptingToday) {
      setMode('today');
      pickBarber(want);
    } else if (data.branch.next_day_booking_enabled && data.tomorrowBarbers.some((x) => x.id === want)) {
      setMode('tomorrow');
      pickBarber(want);
      toast(t('qrTomorrowHint'), 'info');
    } else if (today) {
      pickBarber(want);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // the owner's pre-selected services start chosen (the customer can still change them)
  const preselected = useMemo(() => (data?.services ?? []).filter((s) => s.is_preselected).map((s) => s.id), [data?.services]);
  useEffect(() => {
    if (barberId && !offerId && serviceIds.length === 0 && preselected.length) setServiceIds(preselected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [barberId, preselected]);
  useEffect(() => {
    if (!barberId || !pickedByUser.current) return;
    pickedByUser.current = false;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const id = setTimeout(() => optionsRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }), 120);
    return () => clearTimeout(id);
  }, [barberId]);

  useEffect(() => {
    const digits = phone.replace(/\D/g, '');
    if (!barberId || digits.length < 9) {
      setPrizes([]);
      return;
    }
    const id = setTimeout(() => {
      apiPost<{ saved: { id: string; label: string; game: string }[] }>('/api/public/games', { action: 'saved', slug, phone: phone.trim() })
        .then((r) => {
          setPrizes(r.saved ?? []);
          setRewardId((cur) => (r.saved?.some((x) => x.id === cur) ? cur : r.saved?.[0]?.id ?? null));
        })
        .catch(() => setPrizes([]));
    }, 450);
    return () => clearTimeout(id);
  }, [phone, barberId, slug]);

  const selected = useMemo(() => data?.barbers.find((b) => b.id === barberId) ?? null, [data, barberId]);

  // load next-day slots
  useEffect(() => {
    setSlots(null);
    setSlotAt(null);
    if (mode !== 'tomorrow' || !barberId) return;
    apiGet<{ open: boolean; slots: number[] }>(`/api/public/slots?barberId=${barberId}`)
      .then((r) => setSlots(r.open ? r.slots : []))
      .catch(() => setSlots([]));
  }, [mode, barberId]);

  async function submit() {
    if (!barberId || busy) return; // no double booking from double taps
    if (!name.trim()) return toast(t('enterName'), 'err');
    if (!serviceIds.length && !offerId) return toast(t('pickSomething'), 'err');
    if (mode === 'tomorrow' && !slotAt) return;
    setBusy(true);
    setPhase('sending');
    setSubmitErr(null);
    try {
      const r = await apiPost<{ code: string; requested?: boolean; view?: unknown }>('/api/public/tickets', {
        request: mode === 'request',
        rewardId: prizes.length ? rewardId ?? prizes[0].id : undefined,
        note: mode === 'request' ? note.trim() : undefined,
        barberId,
        name: name.trim(),
        phone: phone.trim(),
        serviceIds,
        offerId,
        slotAt: mode === 'tomorrow' ? slotAt : null,
        deviceId: deviceId(),
      });
      localStorage.setItem('alami-client-name', name.trim());
      if (phone.trim()) localStorage.setItem('alami-client-phone', phone.trim());
      addMyTicket({ code: r.code, slug, active: true });
      // the answer already carries the whole ticket screen → it opens instantly from this
      // copy, with no second request (refreshes later follow the normal rules)
      if (r.view) primeSnapshot(`ticket-${r.code}`, r.view);
      // a short moment on 100 % so the customer sees it worked, then the ticket
      setPhase('done');
      await new Promise((ok) => setTimeout(ok, 450));
      // ?new=1 → the ticket view shows the number + "add to calendar" countdown
      router.replace(`/ticket/${r.code}${r.requested ? '' : '?new=1'}`);
    } catch (e) {
      // This device already holds an active ticket → go back to it.
      if (e instanceof ApiError && e.code === 'ALREADY_HAVE_TICKET' && /^[A-Z0-9]{6,12}$/.test(e.message)) {
        addMyTicket({ code: e.message, slug, active: true });
        toast(t('alreadyHaveTicket'), 'info');
        setPhase('done');
        router.replace(`/ticket/${e.message}`);
        return;
      }
      // stay on the form: the progress panel explains and offers «عاود جرب»
      setSubmitErr(errText(e));
      setPhase('error');
      live.reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <TopBar title={data?.branch.name}>
        {/* coins balance + store (this device's customer) */}
        <CoinsPill />
      </TopBar>
      <main className="mx-auto max-w-3xl space-y-5 px-4 py-5">
        <NetworkBanner variant="client" offline={live.offline} onRetry={live.refresh} />
        {!live.offline && <FreshNotice freshAt={live.freshAt} fetchedAt={live.fetchedAt} onRefresh={live.refresh} />}
        {live.error && <Card className="text-red-600">{errText(live.error)}</Card>}
        {!data && live.loading && <Spinner />}

        {data && (
          <>
            {/* Branch info */}
            <Card className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-3">
                  <h1 className="flex min-w-0 flex-1 items-center gap-3 text-2xl font-black">
                    <Icon3D name="shop" size="lg" />
                    <span className="truncate">{data.branch.name}</span>
                  </h1>
                  {/* welcome audio: tap to play, tap again to stop */}
                  <WelcomeAudio />
                </div>
                {data.branch.address && (
                  <div className="mt-1 text-sm text-zinc-500">
                    <Ico name="location" /> {data.branch.address}{' '}
                    {data.branch.location_url && (
                      <a href={data.branch.location_url} target="_blank" rel="noreferrer" className="font-bold text-brand-600 underline dark:text-brand-400">
                        {t('location')}
                      </a>
                    )}
                  </div>
                )}
                <div className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold">
                  <span>
                    <Ico name="history" /> {t('openHours', { o: data.branch.open_time.slice(0, 5), c: data.branch.close_time.slice(0, 5) })}
                  </span>
                  {data.barbers[0] && <ShopStatus openAt={data.barbers[0].openAt} closeAt={data.barbers[0].closeAt} />}
                </div>
                {/* the day changes at 00:00: today / tomorrow at a glance */}
                <DayIndicator className="mt-2" />
              </div>
              
            </Card>

            {mine.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold">{t('myTickets')}:</span>
                {mine.map((m) => (
                  <Link key={m.code} href={`/ticket/${m.code}`} className="chip bg-brand-500 px-3 py-1.5 text-sm text-zinc-950">
                    <Ico name="ticket" /> {m.code}
                  </Link>
                ))}
              </div>
            )}

            {/* Mode */}
            {!open && (
              <Card className="space-y-2 border-2 border-brand-500/50 text-center">
                <div className="flex justify-center"><Icon3D name="moon" tone="amber" size="lg" /></div>
                <h2 className="text-2xl font-black">{t('closedTitle')}</h2>
                {Number.isFinite(opensToday) && <p className="text-lg font-bold">{t('closedOpensAt', { t: fmtTime(opensToday) })}</p>}
                {canBook && <p className="text-base font-semibold text-zinc-600 dark:text-zinc-300">{t('closedBookTomorrow')}</p>}
                {!canBook && data.branch.phone && (
                  <a href={`tel:${data.branch.phone}`} className="btn3d btn3d-primary inline-flex min-h-12 items-center gap-2 rounded-xl px-5 py-3 text-base font-bold">
                    <Ico name="phone" /> {t('callSalon')}
                  </a>
                )}
              </Card>
            )}
            {open && data.branch.next_day_booking_enabled && (
              <Tabs
                value={mode}
                onChange={(m) => {
                  setMode(m);
                  setBarberId(null);
                }}
                tabs={[
                  { id: 'today', label: <><Ico name="scissors" /> {t('takeTicket')}</> },
                  ...(data.branch.next_day_booking_enabled ? [{ id: 'tomorrow' as const, label: <><Ico name="calendar" /> {t('bookTomorrow')}</> }] : []),
                ]}
              />
            )}

            {/* Barbers */}
            {(open || canBook) && <section>
              <Step n={1} done={!!barberId}>{t('chooseBarber')}</Step>
              {mode === 'request' ? (
                <div className="space-y-2">
                  <p className="rounded-xl bg-violet-500/10 p-3 text-sm font-semibold text-violet-800 dark:text-violet-200">
                    <Ico name="info" /> {t('requestHint')}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {(data.requestBarbers ?? []).map((b) => (
                      <button
                        key={b.id}
                        onClick={() => pickBarber(b.id)}
                        className={cx('rounded-xl border-2 px-4 py-2 font-bold transition', barberId === b.id ? 'border-violet-500 bg-violet-500/15' : 'border-zinc-300 dark:border-zinc-700')}
                      >
                        <Ico name="chair" /> {b.display_name} <span className="text-sm text-zinc-500">({t('chair', { n: b.chair_number })})</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : mode === 'today' ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {data.barbers.length === 0 && <p className="text-zinc-500">{t('noBarbers')}</p>}
                  {data.barbers.map((b) => (
                    <BarberCard key={b.id} b={b} selected={barberId === b.id} onSelect={() => pickBarber(b.id)} />
                  ))}
                </div>
              ) : !data.bookingOpen ? (
                <Card className="text-center text-zinc-500">{t('bookingClosed')}</Card>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {data.tomorrowBarbers.map((b) => (
                    <button
                      key={b.id}
                      onClick={() => pickBarber(b.id)}
                      className={cx(
                        'min-h-14 flex-1 basis-40 rounded-2xl border-2 px-4 py-3 text-lg font-bold',
                        barberId === b.id ? 'border-brand-500 bg-brand-500/15' : 'border-zinc-300 dark:border-zinc-700',
                      )}
                    >
                      <Ico name="chair" /> {b.display_name} <span className="text-sm text-zinc-500">({t('chair', { n: b.chair_number })})</span>
                    </button>
                  ))}
                </div>
              )}
            </section>}

            {/* Scroll anchor: options for the chosen barber start here */}
            <div ref={optionsRef} className="scroll-mt-20" aria-hidden />

            {/* Tomorrow slots */}
            {mode === 'tomorrow' && barberId && (
              <Card>
                <Step n={2} done={!!slotAt}>{t('tomorrowSlots')}</Step>
                <p className="mb-3 rounded-xl bg-amber-100 p-3 text-sm font-semibold text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                  <Ico name="warning" /> {t('bookingNotice')}
                </p>
                {slots === null ? (
                  <Spinner />
                ) : slots.length === 0 ? (
                  <p className="text-zinc-500">{t('noSlots')}</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {slots.map((s) => (
                      <button
                        key={s}
                        onClick={() => setSlotAt(s)}
                        className={cx(
                          'num min-h-12 min-w-[84px] rounded-xl border-2 px-3 py-2 text-lg font-bold',
                          slotAt === s ? 'border-brand-500 bg-brand-500 text-zinc-950' : 'border-zinc-300 dark:border-zinc-700',
                        )}
                      >
                        ~{fmtTime(s)}
                      </button>
                    ))}
                  </div>
                )}
              </Card>
            )}

            {/* Take ticket form */}
            {barberId && (open || canBook) && (mode === 'tomorrow' || mode === 'request' || selected?.acceptingToday) && (
              <Card>
                {/* While booking is in flight the whole form is frozen (no edits, no second tap). */}
                <fieldset disabled={busy} aria-busy={busy || undefined} className="space-y-4 disabled:cursor-not-allowed [&:disabled_*]:cursor-not-allowed">
                <Step n={mode === 'tomorrow' ? 3 : 2} done={serviceIds.length > 0 || !!offerId}>{t('chooseServices')}</Step>
                <ServicePicker
                  services={data.services}
                  offers={mode !== 'tomorrow' ? data.offers : []}
                  serviceIds={serviceIds}
                  offerId={offerId}
                  onChange={(s, o) => {
                    setServiceIds(s);
                    setOfferId(o);
                  }}
                />
                <Step n={mode === 'tomorrow' ? 4 : 3} done={!!name.trim()}>{t('yourInfo')}</Step>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={t('name')}>
                    <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={t('enterName')} />
                  </Field>
                  <Field label={t('phone')}>
                    <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" maxLength={20} dir="ltr" />
                  </Field>
                </div>
                {/* saved game prize(s) for this phone → applied to this turn / booking / request */}
                {prizes.length === 1 && (
                  <div className="reward-card rounded-2xl p-3 text-sm font-bold">
                    <Ico name="trophy" /> {t('prizeAutoApply', { p: prizes[0].label })}
                    <div className="text-xs font-semibold text-zinc-500">{prizes[0].game}</div>
                  </div>
                )}
                {prizes.length > 1 && (
                  <div className="reward-card space-y-2 rounded-2xl p-3">
                    <div className="text-sm font-black">
                      <Ico name="trophy" /> {t('prizeChooseOne', { n: prizes.length })}
                    </div>
                    <div className="grid gap-1.5">
                      {prizes.map((p) => (
                        <label
                          key={p.id}
                          className={cx(
                            'flex cursor-pointer items-center gap-2 rounded-xl border-2 px-3 py-2 text-sm font-bold transition',
                            (rewardId ?? prizes[0].id) === p.id ? 'border-brand-500 bg-brand-500/15' : 'border-zinc-300 dark:border-zinc-700',
                          )}
                        >
                          <input type="radio" name="prize" className="accent-amber-500" checked={(rewardId ?? prizes[0].id) === p.id} onChange={() => setRewardId(p.id)} />
                          <span className="flex-1">{p.label}</span>
                          <span className="text-xs font-semibold text-zinc-500">{p.game}</span>
                        </label>
                      ))}
                    </div>
                    <p className="text-xs text-zinc-500">{t('prizeOthersKept')}</p>
                  </div>
                )}
                {mode === 'request' && (
                  <Field label={`${t('requestNote')} (${t('optional')})`}>
                    <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder={t('requestNotePh')} />
                  </Field>
                )}
                <Button size="lg" className="w-full" loading={busy} disabled={live.offline || (mode === 'tomorrow' && !slotAt)} onClick={submit}>
                  {busy ? (
                    t('processing')
                  ) : mode === 'today' ? (
                    <><Ico name="scissors" /> {t('takeTicket')}</>
                  ) : mode === 'request' ? (
                    <><Ico name="ticket" /> {t('sendRequest')}</>
                  ) : (
                    <><Ico name="calendar" /> {t('confirmBooking')}</>
                  )}
                  {mode === 'today' && selected && !busy && <span className="num text-sm opacity-80">(~{fmtTime(selected.nextFreeAt)})</span>}
                </Button>
                <SubmitProgress
                  phase={phase}
                  error={submitErr}
                  booking={mode === 'tomorrow'}
                  onRetry={() => void submit()}
                  onBack={() => (setPhase('idle'), setSubmitErr(null))}
                />
                </fieldset>
              </Card>
            )}

            {/* Selected barber timeline (today) */}
            {mode === 'today' && selected && (
              <Fold icon="people" title={t('showQueue')}>
                <QueueTimeline queue={selected.queue} blocks={selected.blocks} closeAt={selected.closeAt} />
                <p className="mt-3 text-sm text-zinc-500">
                  <Ico name="info" /> {t('estimateNote', { min: alamiConfig.timing.serviceMinMinutes, max: alamiConfig.timing.serviceMaxMinutes })}
                </p>
              </Fold>
            )}

            {mode === 'today' && selected && !selected.acceptingToday && (
              <Card className="space-y-3 text-center">
                <div className="font-bold text-red-600 dark:text-red-400">{now < selected.openAt ? t('barberStartsAt', { t: fmtTime(selected.openAt) }) : now >= selected.closeAt ? t('barberFinished') : selected.available ? t('fullToday') : t('barberUnavailable')}</div>
                {/* never a dead end: book tomorrow, or call the salon */}
                <div className="flex flex-wrap justify-center gap-2">
                  {data.branch.next_day_booking_enabled && (
                    <Button size="lg" onClick={() => (setMode('tomorrow'), setBarberId(null))}>
                      <Ico name="calendar" /> {t('bookTomorrow')}
                    </Button>
                  )}
                  {data.branch.phone && (
                    <a href={`tel:${data.branch.phone}`} className="btn3d btn3d-soft inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold">
                      <Ico name="phone" /> {t('callSalon')}
                    </a>
                  )}
                </div>
              </Card>
            )}

            {/* Offers */}
            {data.offers.length > 0 && (
              <Fold icon="gift" tone="amber" title={t('offers')} note={String(data.offers.length)}>
                <div className="grid gap-3 sm:grid-cols-2">
                  {data.offers.map((o) => (
                    <div
                      key={o.id}
                      className={cx(
                        'rounded-2xl border-2 p-4',
                        o.activeNow ? 'border-brand-500 bg-brand-500/10' : 'border-dashed border-zinc-300 dark:border-zinc-700',
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-lg font-black">{lang === 'ar' ? o.title_ar : o.title_darja}</span>
                        <Badge tone={o.activeNow ? 'green' : 'zinc'} className="ms-auto">
                          {o.activeNow ? t('offerActiveNow') : `${o.start_time?.slice(0, 5) ?? ''}–${o.end_time?.slice(0, 5) ?? ''}`}
                        </Badge>
                      </div>
                      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{lang === 'ar' ? o.description_ar : o.description_darja}</p>
                      <div className="num mt-2 text-end text-2xl font-black text-brand-600 dark:text-brand-400">{money(o.price)}</div>
                    </div>
                  ))}
                </div>
              </Fold>
            )}

            {/* Games (playable from the ticket once a turn is taken) */}
            {/* games: playable before taking a turn (a prize is saved for the next visit) */}
            {data.games && data.features?.points !== false && <SalonGames slug={slug} games={data.games} deviceId={deviceId()} />}
          </>
        )}
      </main>
    </>
  );
}

function BarberCard({ b, selected, onSelect }: { b: PublicBarberDay; selected: boolean; onSelect: () => void }) {
  const { t } = usePrefs();
  // status computed live from hours + rest times (open / break / closed), not a manual flag
  const status = <LiveStatusBadge b={b} />;
  const look = liveIcon(b);
  return (
    <button
      onClick={onSelect}
      className={cx(
        'card text-start transition',
        selected ? 'border-2 border-brand-500 ring-4 ring-brand-500/20' : 'hover:border-brand-500',
        !b.acceptingToday && 'opacity-70',
      )}
    >
      <div className="flex items-center gap-2">
        <Icon3D name={look.icon} tone={look.tone} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-xl font-black">{b.display_name}</div>
          <div className="text-sm text-zinc-500">{t('chair', { n: b.chair_number })}</div>
        </div>
        {status}
      </div>
      <div className="mt-3 flex items-center justify-between text-base">
        <span className="font-semibold">
          <Ico name="people" /> {b.waitingCount} {t('waiting')}
        </span>
        <span className="font-bold text-brand-600 dark:text-brand-400">
          {t('nextFreeAt', { t: fmtTime(b.nextFreeAt) })}
        </span>
      </div>
    </button>
  );
}

/** Big numbered heading: 1, 2, 3 – turns into a green check once that step is filled in. */
function Step({ n, done, children }: { n: number; done?: boolean; children: React.ReactNode }) {
  return (
    <h2 className="mb-3 flex items-center gap-3 text-xl font-black">
      <span className={cx('num grid h-9 w-9 shrink-0 place-items-center rounded-full text-lg', done ? 'bg-emerald-600 text-white' : 'bg-brand-500 text-zinc-950')}>{done ? <Ico name="check" size={18} /> : n}</span>
      {children}
    </h2>
  );
}
