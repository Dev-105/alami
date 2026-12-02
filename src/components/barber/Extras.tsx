'use client';
import { usePrefs } from '@/components/Providers';
import { ActionButton, Badge, Card } from '@/components/ui';
import { Ico, Icon3D, serviceIcon } from '@/components/Icon';
import { cx, money } from '@/lib/format';
import { businessDate, fmtTime } from '@/lib/time';
import type { GameReward, QueueTicket, ServiceBubble, SpecialOffer } from '@/lib/types';
import { prizeMath } from '@/lib/prize';

type Catalog = { services: ServiceBubble[]; offers: Pick<SpecialOffer, 'id' | 'title_darja' | 'title_ar'>[] };

/** Services / offer chips of a ticket (what the customer chose). */
export function ChoiceChips({ t: tk, services, offers }: { t: Pick<QueueTicket, 'service_ids' | 'offer_id'> } & Catalog) {
  const { lang, t } = usePrefs();
  const offer = tk.offer_id ? offers.find((o) => o.id === tk.offer_id) : undefined;
  const svc = tk.service_ids.map((id) => services.find((s) => s.id === id)).filter(Boolean) as ServiceBubble[];
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {offer && (
        <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2 py-0.5 text-[11px] font-black text-violet-700 dark:text-violet-300">
          <Ico name="gift" size={11} /> {lang === 'ar' ? offer.title_ar : offer.title_darja}
        </span>
      )}
      {svc.map((s) => (
        <span key={s.id} className="inline-flex items-center gap-1 rounded-full bg-brand-500/15 px-2 py-0.5 text-[11px] font-black text-brand-800 dark:text-brand-200">
          <Ico name={serviceIcon(s.emoji)} size={11} /> {lang === 'ar' ? s.name_ar : s.name_darja}
        </span>
      ))}
      {!offer && !svc.length && <span className="text-[11px] text-zinc-400">{t('noServicesChosen')}</span>}
    </div>
  );
}

/** wa.me link with a ready reminder text (Moroccan 06/07 numbers → 2126/2127). */
export function whatsappUrl(phone: string, text: string): string | null {
  let d = phone.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 10 && d.startsWith('0')) d = '212' + d.slice(1);
  if (d.length < 9) return null;
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}

export function WhatsAppButton({ phone, text }: { phone: string; text: string }) {
  const { t } = usePrefs();
  const url = whatsappUrl(phone, text);
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      title={t('whatsappRemind')}
      aria-label={t('whatsappRemind')}
      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-0.5 text-[11px] font-black text-emerald-700 transition hover:bg-emerald-500/25 dark:text-emerald-300"
    >
      <Ico name="whatsapp" size={12} /> {t('whatsappRemind')}
    </a>
  );
}

/** Fiery prize badge for a game winner (shown on the barber's ticket card). */
export function RewardBadge({ reward, expected }: { reward: GameReward; expected?: number }) {
  const { t } = usePrefs();
  // with the ticket's price: the exact amount to collect + the prize's value (booked in expenses)
  const pm = expected !== undefined ? prizeMath(reward, expected) : null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className="reward-fire inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-black text-white">
        <Ico name="fire" size={12} /> {t('winner')}: {reward.label}
      </span>
      {pm && reward.type !== 'coins' && (
        <span className="prize-amount num inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-black">
          {reward.type === 'item' ? t('prizeWorth', { a: money(pm.worth) }) : <>{t('prizeOff', { a: money(pm.worth) })} · {t('prizeCollect', { a: money(pm.collect) })}</>}
        </span>
      )}
    </span>
  );
}

/** After-hours requests ("طلبات") waiting for this barber's OK. */
export function RequestsCard({
  requests,
  onApprove,
  onReject,
  ...cat
}: { requests: QueueTicket[]; onApprove: (id: string) => Promise<unknown>; onReject: (id: string) => Promise<unknown> } & Catalog) {
  const { t } = usePrefs();
  if (!requests.length) return null;
  return (
    <Card id="requests" className="scroll-mt-24 space-y-2 border-2 border-violet-500/60 bg-violet-500/5">
      <h2 className="flex items-center gap-2 text-lg font-extrabold">
        <Icon3D name="ticket" size="sm" tone="violet" /> {t('requestsTitle')}
        <span className="num flex h-7 min-w-7 items-center justify-center rounded-full bg-violet-600 px-2 text-sm font-black text-white">{requests.length}</span>
      </h2>
      <p className="text-xs text-zinc-500">{t('requestsHint')}</p>
      <ul className="space-y-2">
        {requests.map((r) => (
          <li key={r.id} className={cx('anim-in rounded-2xl border p-3', r.game_reward ? 'reward-card' : 'border-violet-500/30 bg-white dark:bg-zinc-900')}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-black">{r.client_name}</span>
              {r.game_reward && <RewardBadge reward={r.game_reward} expected={Number(r.expected_price)} />}
              {/* time context: for which day, sent when */}
              <Badge tone="violet">
                <Ico name="calendar" size={11} /> {r.service_date === businessDate() ? t('forToday') : t('forDate', { d: r.service_date })}
              </Badge>
              <span className="num text-xs text-zinc-500">
                <Ico name="clock" size={11} /> {t('sentAt', { t: fmtTime(r.created_at) })}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              {r.client_phone ? (
                <>
                  <a href={`tel:${r.client_phone}`} className="num font-bold underline" dir="ltr">
                    {r.client_phone}
                  </a>
                  <WhatsAppButton phone={r.client_phone} text={t('waRequestText', { n: r.client_name })} />
                </>
              ) : (
                <span className="text-zinc-400">{t('noPhone')}</span>
              )}
              <span className="num text-zinc-500">· {money(r.expected_price)}</span>
            </div>
            <ChoiceChips t={r} {...cat} />
            {r.request_note && <p className="mt-1 text-xs text-zinc-500">“{r.request_note}”</p>}
            <div className="mt-2 flex gap-2">
              <ActionButton onClick={() => onApprove(r.id)} className="btn3d btn3d-success inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl text-sm font-black">
                <Ico name="check" /> {t('approve')}
              </ActionButton>
              <ActionButton onClick={() => onReject(r.id)} className="btn3d btn3d-soft inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-bold text-red-600">
                <Ico name="x" /> {t('reject')}
              </ActionButton>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export interface TomorrowData {
  date: string;
  dayOff: { start_date: string; end_date: string } | null;
  openAt: number;
  tickets: (QueueTicket & { startAt: number; endAt: number })[];
}

/** Tomorrow at a glance: ordered customers, estimated times, what to prepare. */
export function TomorrowCard({ data, onAdd, ...cat }: { data: TomorrowData; onAdd?: () => void } & Catalog) {
  const { t, lang } = usePrefs();
  const prep = new Map<string, number>();
  for (const tk of data.tickets) {
    const offer = tk.offer_id ? cat.offers.find((o) => o.id === tk.offer_id) : undefined;
    if (offer) prep.set(lang === 'ar' ? offer.title_ar : offer.title_darja, (prep.get(lang === 'ar' ? offer.title_ar : offer.title_darja) ?? 0) + 1);
    for (const id of tk.service_ids) {
      const s = cat.services.find((x) => x.id === id);
      if (s) prep.set(lang === 'ar' ? s.name_ar : s.name_darja, (prep.get(lang === 'ar' ? s.name_ar : s.name_darja) ?? 0) + 1);
    }
  }
  const total = data.tickets.reduce((a, x) => a + Number(x.expected_price), 0);
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex flex-1 items-center gap-2 text-lg font-extrabold">
          <Icon3D name="calendar" size="sm" tone="violet" /> {t('tomorrowTitle')} <span className="num text-sm text-zinc-500">{data.date}</span>
        </h2>
        <Badge tone="violet">{data.tickets.length}</Badge>
        {onAdd && (
          <button onClick={onAdd} className="btn3d btn3d-primary inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-black">
            <Ico name="plus" size={14} /> {t('addTomorrow')}
          </button>
        )}
      </div>
      {data.dayOff ? (
        <p className="rounded-xl bg-sky-500/10 p-3 text-sm font-bold text-sky-700 dark:text-sky-300">
          <Ico name="vacation" /> {t('daysOff')}: <span className="num">{data.dayOff.start_date} → {data.dayOff.end_date}</span>
        </p>
      ) : data.tickets.length === 0 ? (
        <p className="text-sm text-zinc-500">{t('tomorrowEmpty')}</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5 text-xs">
            <span className="font-bold text-zinc-500">{t('toPrepare')}:</span>
            {[...prep.entries()].map(([k, n]) => (
              <Badge key={k}>
                <span className="num">{n}×</span> {k}
              </Badge>
            ))}
            <Badge tone="green">≈ {money(total)}</Badge>
          </div>
          <ol className="relative space-y-2 border-s-2 border-violet-500/30 ps-4">
            {data.tickets.map((tk) => (
              <li key={tk.id} className="anim-in relative">
                <span className="absolute -start-[1.4rem] top-2 h-3 w-3 rounded-full bg-violet-500 ring-4 ring-violet-500/20" />
                <div className={cx('rounded-xl border p-2.5', tk.game_reward ? 'reward-card' : 'border-zinc-200 dark:border-zinc-800')}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="num text-base font-black">~{fmtTime(tk.startAt)}</span>
                    <span className="font-bold">
                      #{tk.queue_number} · {tk.client_name}
                    </span>
                    {tk.is_booking && <Badge tone="violet">{t('booking')}</Badge>}
                    {tk.game_reward && <RewardBadge reward={tk.game_reward} expected={Number(tk.expected_price)} />}
                    {tk.client_phone && (
                      <WhatsAppButton phone={tk.client_phone} text={t('waTomorrowText', { n: tk.client_name, t: fmtTime(tk.startAt) })} />
                    )}
                  </div>
                  <ChoiceChips t={tk} {...cat} />
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </Card>
  );
}
