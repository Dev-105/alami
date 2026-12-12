'use client';
import { usePrefs } from '@/components/Providers';
import { Badge, Card } from '@/components/ui';
import { Ico, Icon3D } from '@/components/Icon';
import { cx } from '@/lib/format';
import { SATISFACTION } from '@/components/customer/Complaint';
import type { AdminData } from './shared';

const face = (r: number) => (r <= 2 ? SATISFACTION[0].face : r >= 4 ? SATISFACTION[2].face : SATISFACTION[1].face);

/**
 * Owner oversight: customer complaints ("réclamations"), newest first.
 * No reply / "mark as read" button: entering the section marks everything as seen.
 * Items newer than the previous visit (`seenBefore`) stand out in strong red with "جديد".
 */
export function ComplaintsPanel({ data, seenBefore }: { data: AdminData; seenBefore: number }) {
  const { t } = usePrefs();
  if (!data.complaints) return null; // migration 015 not run
  const names = Object.fromEntries(data.barbers.map((b) => [b.id, b.display_name]));
  const rows = data.complaints;
  const isNew = (c: (typeof rows)[number]) => new Date(c.created_at).getTime() > seenBefore;
  const nNew = rows.filter(isNew).length;
  // complaints count per barber
  const per = Object.entries(rows.reduce<Record<string, number>>((m, c) => ((m[c.barber_id ?? ''] = (m[c.barber_id ?? ''] ?? 0) + 1), m), {})).filter(([id]) => id);

  return (
    <Card className="space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-extrabold">
        <Icon3D name="warning" tone={nNew ? 'red' : 'zinc'} size="sm" /> {t('complaintsTitle')}
        {nNew > 0 && <Badge tone="red">{t('newCount', { n: nNew })}</Badge>}
      </h2>
      {per.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {per.map(([id, n]) => (
            <Badge key={id}>
              {names[id] ?? '—'} · <span className="num">{n}</span>
            </Badge>
          ))}
        </div>
      )}
      {rows.length === 0 && <p className="text-sm text-zinc-500">{t('complaintsNone')}</p>}
      <ul className="space-y-2">
        {rows.map((c) => {
          const fresh = isNew(c);
          return (
            <li key={c.id} className={cx('rounded-2xl border p-3 text-sm', fresh ? 'feedback-new-red' : 'border-zinc-200 dark:border-zinc-800')}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-2xl leading-none">{face(c.rating)}</span>
                <div className="min-w-0 flex-1 space-y-0.5">
                  {/* من عند من → إلى شمن حلاق */}
                  <div>
                    <span className="text-xs text-zinc-500">{t('complaintFrom')}: </span>
                    <span className="font-black">{c.client_name ?? '—'}</span>
                    {c.ticket?.client_phone && (
                      <a href={`tel:${c.ticket.client_phone}`} className="num ms-1 text-xs font-bold underline" dir="ltr">
                        {c.ticket.client_phone}
                      </a>
                    )}
                    {c.ticket && <span className="num ms-1 text-xs text-zinc-500">#{c.ticket.queue_number}</span>}
                  </div>
                  <div>
                    <span className="text-xs text-zinc-500">{t('complaintAgainst')}: </span>
                    <span className="font-black text-red-600 dark:text-red-400">{names[c.barber_id ?? ''] ?? c.barber_name ?? '—'}</span>
                  </div>
                </div>
                {fresh && (
                  <Badge tone="red">
                    <Ico name="bolt" size={11} /> {t('newItem')}
                  </Badge>
                )}
                <span className="num text-xs text-zinc-500">{new Date(c.created_at).toLocaleString('fr-MA', { dateStyle: 'short', timeStyle: 'short' })}</span>
              </div>
              <p className="mt-1 whitespace-pre-wrap">{c.description}</p>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
