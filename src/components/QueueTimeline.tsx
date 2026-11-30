'use client';
import { fmtTime } from '@/lib/time';
import { cx } from '@/lib/format';
import type { Block, PublicQueueItem } from '@/lib/types';
import { usePrefs } from './Providers';
import { Badge } from './ui';
import { Ico, Icon3D } from './Icon';

type Row = { kind: 'ticket'; at: number; item: PublicQueueItem } | { kind: 'block'; at: number; block: Block };

/**
 * Transparent queue timeline: numbers + approximate times + break blocks.
 * Client names are never shown here (optional `names` map is for the barber view only).
 */
export function QueueTimeline({
  queue,
  blocks,
  highlightId,
  names,
  closeAt,
}: {
  queue: PublicQueueItem[];
  blocks: Block[];
  highlightId?: string;
  names?: Record<string, string>;
  closeAt?: number;
}) {
  const { t } = usePrefs();
  const now = Date.now();
  const rows: Row[] = [
    ...queue.map((item) => ({ kind: 'ticket' as const, at: item.startAt, item })),
    ...blocks.filter((b) => b.end > now).map((block) => ({ kind: 'block' as const, at: block.start, block })),
  ].sort((a, b) => a.at - b.at);

  if (!queue.length && !rows.length) return <p className="py-4 text-center text-sm text-zinc-500">{t('emptyQueue')}</p>;

  return (
    <ol className="relative space-y-2 border-s-2 border-dashed border-zinc-300 ps-4 dark:border-zinc-700">
      {!queue.length && <li className="text-sm text-zinc-500">{t('emptyQueue')}</li>}
      {rows.map((r) => {
        if (r.kind === 'block') {
          const isAway = r.block.kind === 'away';
          return (
            <li key={`b${r.block.start}`} className="relative">
              <span className="absolute -start-[23px] top-3 h-3 w-3 rounded-full bg-zinc-400" />
              <div className="flex items-center gap-2 rounded-xl bg-[repeating-linear-gradient(45deg,transparent,transparent_6px,rgba(120,120,120,.12)_6px,rgba(120,120,120,.12)_12px)] px-3 py-2 text-sm text-zinc-500">
                <Icon3D name={isAway ? 'door' : 'coffee'} tone="zinc" size="xs" />
                <span className="font-semibold">{isAway ? t('awayBlock') : t('breakBlock')}</span>
                <span className="num ms-auto">
                  {fmtTime(r.block.start)}
                  {!isAway && ` – ${fmtTime(r.block.end)}`}
                </span>
              </div>
            </li>
          );
        }
        const it = r.item;
        const mine = it.id === highlightId;
        const inChair = it.status === 'in_service';
        return (
          <li key={it.id} className="relative" style={{ viewTransitionName: `tl-${it.id}` }}>
            <span
              className={cx(
                'absolute -start-[23px] top-4 h-3 w-3 rounded-full',
                inChair ? 'bg-emerald-500' : mine ? 'bg-brand-500' : 'bg-zinc-300 dark:bg-zinc-600',
              )}
            />
            <div
              className={cx(
                'flex items-center gap-3 rounded-xl border px-3 py-2',
                mine
                  ? 'border-brand-500 bg-brand-500/10'
                  : 'border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900',
              )}
            >
              <div className={cx('num w-10 text-center text-xl font-black', mine && 'text-brand-600 dark:text-brand-400')}>
                {it.number}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold">
                  {names?.[it.id] ? <span className="truncate">{names[it.id]}</span> : mine ? <span>{t('you')}</span> : null}
                  {inChair && <Badge tone="green">{t('inService')}</Badge>}
                  {it.status === 'called' && <Badge tone="amber">{t('called')}</Badge>}
                  {it.isBooking && <Badge tone="violet">{t('booking')}</Badge>}
                  {it.isWalkIn && <Badge tone="blue">{t('walkIn')}</Badge>}
                  {it.beyondClosing && <Badge tone="red"><Ico name="warning" size={11} /></Badge>}
                </div>
                <div className="text-xs text-zinc-500">
                  ~{it.duration} {t('minShort')}
                  {!inChair && it.earlyAt < it.startAt - 60_000 && (
                    <span className="ms-2">
                      <Ico name="bolt" /> <span className="num">{fmtTime(it.earlyAt)}</span>
                    </span>
                  )}
                </div>
              </div>
              <div className="text-end">
                <div className="num text-lg font-extrabold">{fmtTime(inChair ? it.endAt : it.startAt)}</div>
                <div className="text-[10px] text-zinc-500">{t('approx')}</div>
              </div>
            </div>
          </li>
        );
      })}
      {closeAt && (
        <li className="relative text-xs font-semibold text-zinc-500">
          <span className="absolute -start-[23px] top-0.5 h-3 w-3 rounded-full bg-red-500" />
          <Ico name="lock" /> {t('closeTime')} <span className="num">{fmtTime(closeAt)}</span>
        </li>
      )}
    </ol>
  );
}
