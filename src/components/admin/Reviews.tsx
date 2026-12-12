'use client';
import { useState } from 'react';
import { usePrefs } from '@/components/Providers';
import { Badge, Card } from '@/components/ui';
import { Ico, Icon3D } from '@/components/Icon';
import { cx, money } from '@/lib/format';
import { alamiConfig } from '@/config/alami.config';
import { SATISFACTION } from '@/components/customer/Complaint';
import type { AdminData } from './shared';

const face = (r: number) => (r <= 2 ? SATISFACTION[0].face : r >= 4 ? SATISFACTION[2].face : SATISFACTION[1].face);

/**
 * Reviews (المراجعات) – kept apart from complaints. The price check is for the owner only:
 * nothing is shown when the price matches, a red line when the customer said another amount.
 */
export function ReviewsPanel({ data, seenBefore = Infinity }: { data: AdminData; seenBefore?: number }) {
  const { t } = usePrefs();
  const [onlyDiff, setOnlyDiff] = useState(false);
  const names = Object.fromEntries(data.barbers.map((b) => [b.id, b.display_name]));
  const all = data.reviews ?? [];
  const diff = (r: (typeof all)[number]) =>
    !!r.paid_mismatch || (r.paid_claim != null && r.recorded != null && Math.abs(Number(r.paid_claim) - r.recorded) > alamiConfig.loyalty.paidToleranceDh);
  const rows = onlyDiff ? all.filter(diff) : all;
  const nDiff = all.filter(diff).length;
  const isNew = (r: (typeof all)[number]) => !!r.finished_at && new Date(r.finished_at).getTime() > seenBefore;
  const nNew = all.filter(isNew).length;
  if (!all.length) return null;

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex flex-1 items-center gap-2 text-lg font-extrabold">
          <Icon3D name="stars" tone="amber" size="sm" /> {t('reviewsTitle')}
          {nNew > 0 && <Badge tone="green">{t('newCount', { n: nNew })}</Badge>}
        </h2>
        {nDiff > 0 && (
          <button onClick={() => setOnlyDiff((v) => !v)} className={cx('btn3d rounded-full px-3 py-1 text-xs font-black', onlyDiff ? 'btn3d-danger' : 'btn3d-soft')}>
            <Ico name="warning" size={11} /> {t('reviewsPriceDiff')} · <span className="num">{nDiff}</span>
          </button>
        )}
      </div>
      <ul className="space-y-2">
        {rows.slice(0, 80).map((r) => {
          const bad = diff(r);
          const fresh = isNew(r);
          // new since the last visit: strong green (yellow when the price differs); seen: normal
          return (
            <li
              key={r.id}
              className={cx('rounded-2xl border p-3 text-sm', fresh ? (bad ? 'feedback-new-yellow' : 'feedback-new-green') : bad ? 'border-red-500/40' : 'border-zinc-200 dark:border-zinc-800')}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-2xl leading-none">{face(r.rating)}</span>
                <span className="font-black">{r.client_name}</span>
                <Badge>{names[r.barber_id] ?? r.barber_name ?? '—'}</Badge>
                {fresh && (
                  <Badge tone={bad ? 'amber' : 'green'}>
                    <Ico name="bolt" size={11} /> {t('newItem')}
                  </Badge>
                )}
                <span className="num ms-auto text-xs text-zinc-500">{r.service_date}</span>
              </div>
              {r.feedback && <p className="mt-1 whitespace-pre-wrap text-zinc-600 dark:text-zinc-300">{r.feedback}</p>}
              {/* price: silent when it matches, highlighted when it differs */}
              {bad && (
                <p className="mt-1 rounded-xl bg-red-500/10 px-2 py-1 text-xs font-black text-red-700 dark:text-red-300">
                  <Ico name="warning" size={11} /> {t('reviewPriceDiffLine', { r: money(r.recorded ?? 0), c: money(r.paid_claim ?? 0) })}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
