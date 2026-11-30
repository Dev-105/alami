'use client';
import { alamiConfig } from '@/config/alami.config';
import { cx, money } from '@/lib/format';
import type { ServiceBubble, SpecialOffer } from '@/lib/types';
import { usePrefs } from './Providers';
import { Badge } from './ui';
import { Ico, serviceIcon } from './Icon';

export type OfferWithFlag = SpecialOffer & { activeNow?: boolean };

export function selectionSummary(serviceIds: string[], offerId: string | null, services: ServiceBubble[], offers: OfferWithFlag[]) {
  const offer = offerId ? offers.find((o) => o.id === offerId) : undefined;
  if (offer) return { duration: offer.duration_minutes, price: Number(offer.price) };
  const chosen = services.filter((s) => serviceIds.includes(s.id));
  return {
    duration: chosen.reduce((a, s) => a + s.duration_minutes, 0) || alamiConfig.timing.serviceDefaultMinutes,
    price: chosen.reduce((a, s) => a + Number(s.price), 0),
  };
}

/** Service bubbles (multi-select) + special offers (single, exclusive). */
export function ServicePicker({
  services,
  offers,
  serviceIds,
  offerId,
  onChange,
  onlyActiveOffers = true,
}: {
  services: ServiceBubble[];
  offers: OfferWithFlag[];
  serviceIds: string[];
  offerId: string | null;
  onChange: (serviceIds: string[], offerId: string | null) => void;
  onlyActiveOffers?: boolean;
}) {
  const { t, lang } = usePrefs();
  const usable = offers.filter((o) => !onlyActiveOffers || o.activeNow !== false);
  const sum = selectionSummary(serviceIds, offerId, services, offers);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {services.map((s) => {
          const on = !offerId && serviceIds.includes(s.id);
          return (
            <button
              type="button"
              key={s.id}
              onClick={() => onChange(on ? serviceIds.filter((x) => x !== s.id) : [...serviceIds, s.id], null)}
              className={cx(
                'flex items-center gap-1.5 rounded-full border-2 px-3.5 py-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-60',
                on
                  ? 'border-brand-500 bg-brand-500 text-zinc-950'
                  : 'border-zinc-300 bg-white hover:border-brand-500 dark:border-zinc-700 dark:bg-zinc-900',
              )}
            >
              <Ico name={serviceIcon(s.emoji)} />
              <span>{lang === 'ar' ? s.name_ar : s.name_darja}</span>
              <span className="num text-xs opacity-70">{money(s.price)}</span>
            </button>
          );
        })}
      </div>

      {usable.length > 0 && (
        <>
          <div className="text-xs font-bold text-zinc-500">{t('orOffer')}</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {usable.map((o) => {
              const on = offerId === o.id;
              return (
                <button
                  type="button"
                  key={o.id}
                  onClick={() => onChange([], on ? null : o.id)}
                  className={cx(
                    'rounded-2xl border-2 p-3 text-start transition disabled:cursor-not-allowed disabled:opacity-60',
                    on ? 'border-brand-500 bg-brand-500/15' : 'border-dashed border-zinc-300 hover:border-brand-500 dark:border-zinc-700',
                  )}
                >
                  <div className="flex items-center gap-2 font-extrabold">
                    <Ico name="gift" /> {lang === 'ar' ? o.title_ar : o.title_darja}
                    <span className="num ms-auto text-brand-600 dark:text-brand-400">{money(o.price)}</span>
                  </div>
                  <div className="text-xs text-zinc-500">{lang === 'ar' ? o.description_ar : o.description_darja}</div>
                </button>
              );
            })}
          </div>
        </>
      )}

      <div className="flex items-center gap-3 text-sm">
        <Badge tone="zinc">
          <Ico name="stopwatch" /> {t('estimatedDuration')}: ~{sum.duration} {t('minShort')}
        </Badge>
        <Badge tone="amber">
          <Ico name="wallet" /> {t('expectedPrice')}: {money(sum.price)}
        </Badge>
      </div>
    </div>
  );
}
