'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { TopBar } from '@/components/TopBar';
import { usePrefs } from '@/components/Providers';
import { NetworkBanner } from '@/components/NetworkBanner';
import { QueueTimeline } from '@/components/QueueTimeline';
import { ServicePicker, type OfferWithFlag } from '@/components/ServicePicker';
import { Badge, Button, Card, Field, Input, Spinner, Tabs } from '@/components/ui';
import { useLiveData } from '@/lib/hooks';
import { FreshNotice } from '@/components/FreshNotice';
import { apiGet, apiPost } from '@/lib/api';
import { addMyTicket, deviceId, getVisibleTickets, type MyTicket } from '@/lib/myTickets';
import { ApiError } from '@/lib/api';
import { WelcomeAudio } from '@/components/WelcomeAudio';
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
}

export default function SalonPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { t, lang, errText, toast } = usePrefs();
  const live = useLiveData<SalonData>(`/api/public/salon/${slug}`, {
    snapshotKey: `salon-${slug}`,
    cooldownSec: alamiConfig.timing.customerLockSeconds,
    manualOnly: true,
  });
  const data = live.data;

  const [mode, setMode] = useState<'today' | 'tomorrow'>('today');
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
  useEffect(() => {
    if (!barberId || !pickedByUser.current) return;
    pickedByUser.current = false;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const id = setTimeout(() => optionsRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }), 120);
    return () => clearTimeout(id);
  }, [barberId]);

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
    try {
      const r = await apiPost<{ code: string }>('/api/public/tickets', {
        barberId,
        name: name.trim(),
        phone: phone.trim(),
        serviceIds,
        offerId,
        slotAt: mode === 'tomorrow' ? slotAt : null,
        deviceId: deviceId(),
      });
      localStorage.setItem('alami-client-name', name.trim());
      addMyTicket({ code: r.code, slug, active: true });
      router.replace(`/ticket/${r.code}`);
    } catch (e) {
      // This device already holds an active ticket → go back to it.
      if (e instanceof ApiError && e.code === 'ALREADY_HAVE_TICKET' && /^[A-Z0-9]{6,12}$/.test(e.message)) {
        addMyTicket({ code: e.message, slug, active: true });
        toast(t('alreadyHaveTicket'), 'info');
        router.replace(`/ticket/${e.message}`);
        return;
      }
      toast(errText(e), 'err');
      live.reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <TopBar title={data?.branch.name} />
      <main className="mx-auto max-w-3xl space-y-5 px-4 py-5">
        <NetworkBanner variant="client" offline={live.offline} onRetry={live.refresh} cooldownLeft={live.cooldownLeft} />
        {!live.offline && <FreshNotice freshAt={live.freshAt} fetchedAt={live.fetchedAt} cooldownLeft={live.cooldownLeft} onRefresh={live.refresh} />}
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
                <div className="mt-1 text-sm font-semibold">
                  <Ico name="history" /> {t('openHours', { o: data.branch.open_time.slice(0, 5), c: data.branch.close_time.slice(0, 5) })}
                </div>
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

            {/* Offers */}
            {data.offers.length > 0 && (
              <section>
                <h2 className="mb-2 flex items-center gap-2 text-lg font-extrabold"><Icon3D name="fire" tone="red" size="sm" />{t('offers')}</h2>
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
              </section>
            )}

            {/* Mode */}
            {data.branch.next_day_booking_enabled && (
              <Tabs
                value={mode}
                onChange={(m) => {
                  setMode(m);
                  setBarberId(null);
                }}
                tabs={[
                  { id: 'today', label: <><Ico name="scissors" /> {t('takeTicket')}</> },
                  { id: 'tomorrow', label: <><Ico name="calendar" /> {t('bookTomorrow')}</> },
                ]}
              />
            )}

            {/* Barbers */}
            <section>
              <h2 className="mb-2 text-lg font-extrabold">{t('chooseBarber')}</h2>
              {mode === 'today' ? (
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
                        'rounded-xl border-2 px-4 py-2 font-bold',
                        barberId === b.id ? 'border-brand-500 bg-brand-500/15' : 'border-zinc-300 dark:border-zinc-700',
                      )}
                    >
                      <Ico name="chair" /> {b.display_name} <span className="text-xs text-zinc-500">({t('chair', { n: b.chair_number })})</span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Scroll anchor: options for the chosen barber start here */}
            <div ref={optionsRef} className="scroll-mt-20" aria-hidden />

            {/* Selected barber timeline (today) */}
            {mode === 'today' && selected && (
              <Card>
                <h3 className="mb-3 font-extrabold">
                  {t('timeline')} – {selected.display_name}
                </h3>
                <QueueTimeline queue={selected.queue} blocks={selected.blocks} closeAt={selected.closeAt} />
                <p className="mt-3 text-xs text-zinc-500">
                  <Ico name="info" /> {t('estimateNote', { min: alamiConfig.timing.serviceMinMinutes, max: alamiConfig.timing.serviceMaxMinutes })}
                </p>
              </Card>
            )}

            {/* Tomorrow slots */}
            {mode === 'tomorrow' && barberId && (
              <Card>
                <h3 className="mb-2 font-extrabold">{t('tomorrowSlots')}</h3>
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
                          'num rounded-xl border-2 px-3 py-2 font-bold',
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
            {barberId && (mode === 'tomorrow' || selected?.acceptingToday) && (
              <Card>
                {/* While booking is in flight the whole form is frozen (no edits, no second tap). */}
                <fieldset disabled={busy} aria-busy={busy || undefined} className="space-y-4 disabled:cursor-not-allowed [&:disabled_*]:cursor-not-allowed">
                <h3 className="text-lg font-extrabold">{t('chooseServices')}</h3>
                <ServicePicker
                  services={data.services}
                  offers={mode === 'today' ? data.offers : []}
                  serviceIds={serviceIds}
                  offerId={offerId}
                  onChange={(s, o) => {
                    setServiceIds(s);
                    setOfferId(o);
                  }}
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={t('name')}>
                    <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={t('enterName')} />
                  </Field>
                  <Field label={t('phone')}>
                    <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" maxLength={20} dir="ltr" />
                  </Field>
                </div>
                <Button size="lg" className="w-full" loading={busy} disabled={live.offline || (mode === 'tomorrow' && !slotAt)} onClick={submit}>
                  {busy ? t('processing') : mode === 'today' ? <><Ico name="scissors" /> {t('takeTicket')}</> : <><Ico name="calendar" /> {t('confirmBooking')}</>}
                  {mode === 'today' && selected && !busy && <span className="num text-sm opacity-80">(~{fmtTime(selected.nextFreeAt)})</span>}
                </Button>
                </fieldset>
              </Card>
            )}

            {mode === 'today' && selected && !selected.acceptingToday && (
              <Card className="text-center font-bold text-red-600 dark:text-red-400">
                {selected.available ? t('fullToday') : t('barberUnavailable')}
              </Card>
            )}
          </>
        )}
      </main>
    </>
  );
}

function BarberCard({ b, selected, onSelect }: { b: PublicBarberDay; selected: boolean; onSelect: () => void }) {
  const { t } = usePrefs();
  const status =
    b.chair_status === 'on_break' ? (
      <Badge tone="amber"><Ico name="coffee" /> {t('chairOnBreak')}</Badge>
    ) : b.chair_status === 'closed' ? (
      <Badge tone="red">{t('chairClosed')}</Badge>
    ) : (
      <Badge tone="green">{t('chairAvailable')}</Badge>
    );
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
        <Icon3D name={b.chair_status === 'on_break' ? 'coffee' : b.chair_status === 'closed' ? 'lock' : 'chair'} tone={b.chair_status === 'on_break' ? 'amber' : b.chair_status === 'closed' ? 'red' : 'green'} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-black">{b.display_name}</div>
          <div className="text-xs text-zinc-500">{t('chair', { n: b.chair_number })}</div>
        </div>
        {status}
      </div>
      <div className="mt-3 flex items-center justify-between text-sm">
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
