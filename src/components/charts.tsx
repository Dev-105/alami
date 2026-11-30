'use client';
import { useState } from 'react';
import { cx } from '@/lib/format';

/**
 * Lightweight SVG/HTML charts (no chart library).
 * Marks: thin bars, 4px rounded data-end, 2px gaps, recessive grid, hover tooltip,
 * values in text ink (never series color). Single-series charts use --series-1.
 */

export interface BarDatum {
  key: string;
  label: string;
  value: number;
  tip?: string;
}

/** Vertical bars (single series) with hover tooltip and sparse axis labels. */
export function BarChart({
  data,
  height = 150,
  format = (v: number) => String(v),
  labelEvery = 1,
  ariaLabel,
}: {
  data: BarDatum[];
  height?: number;
  format?: (v: number) => string;
  labelEvery?: number;
  ariaLabel: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const peak = data.reduce((m, d, i) => (d.value > (data[m]?.value ?? -1) ? i : m), 0);
  return (
    <div className="relative" dir="ltr" role="img" aria-label={ariaLabel}>
      {/* recessive grid: 3 lines */}
      <div className="pointer-events-none absolute inset-x-0 top-0" style={{ height }}>
        {[0, 0.5, 1].map((f) => (
          <div key={f} className="absolute inset-x-0 border-t" style={{ top: `${f * 100}%`, borderColor: 'var(--chart-grid)' }} />
        ))}
      </div>
      <div className="flex items-end gap-[2px]" style={{ height }}>
        {data.map((d, i) => (
          <div
            key={d.key}
            className="relative flex h-full flex-1 cursor-default items-end"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            onTouchStart={() => setHover(i)}
          >
            <div
              className={cx('w-full rounded-t-[4px] transition-opacity', hover !== null && hover !== i && 'opacity-40')}
              style={{ height: `${(d.value / max) * 100}%`, minHeight: d.value > 0 ? 2 : 0, background: 'var(--series-1)' }}
            />
            {i === peak && d.value > 0 && hover === null && (
              <span className="num absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] font-bold text-zinc-700 dark:text-zinc-200">
                {format(d.value)}
              </span>
            )}
            {hover === i && (
              <div className="num absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 whitespace-nowrap rounded-lg bg-zinc-900 px-2 py-1 text-[11px] font-bold text-white shadow-lg dark:bg-white dark:text-zinc-900">
                {d.label}: {d.tip ?? format(d.value)}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-[2px]">
        {data.map((d, i) => (
          <div key={d.key} className="num flex-1 truncate text-center text-[9px] text-zinc-500">
            {i % labelEvery === 0 ? d.label : ''}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Horizontal ranked bars with direct value labels (e.g. revenue per barber). */
export function HBarList({ rows, format }: { rows: { key: string; label: string; value: number; sub?: string }[]; format: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
            <span className="font-bold">{r.label}</span>
            <span className="flex items-baseline gap-2 text-xs text-zinc-500">
              {r.sub && <span>{r.sub}</span>}
              <b className="num text-sm text-zinc-900 dark:text-zinc-100">{format(r.value)}</b>
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-zinc-100 dark:bg-zinc-800" dir="ltr">
            <div className="h-full rounded-[4px]" style={{ width: `${(r.value / max) * 100}%`, background: 'var(--series-1)' }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** 100% stacked bar + legend with values (legend doubles as the visible labels). */
export function StackBar({ parts, format }: { parts: { key: string; label: string; value: number; color: string }[]; format: (v: number) => string }) {
  const [hover, setHover] = useState<string | null>(null);
  const shown = parts.filter((p) => p.value > 0);
  const total = shown.reduce((a, p) => a + p.value, 0) || 1;
  return (
    <div>
      <div className="flex h-5 gap-[2px] overflow-hidden rounded-[4px]" dir="ltr">
        {shown.map((p) => (
          <div
            key={p.key}
            title={`${p.label}: ${format(p.value)}`}
            onMouseEnter={() => setHover(p.key)}
            onMouseLeave={() => setHover(null)}
            className={cx('h-full transition-opacity', hover && hover !== p.key && 'opacity-40')}
            style={{ width: `${(p.value / total) * 100}%`, background: p.color }}
          />
        ))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-2" onMouseEnter={() => setHover(p.key)} onMouseLeave={() => setHover(null)}>
            <span className="h-3 w-3 shrink-0 rounded-[3px]" style={{ background: p.color }} />
            <span className="flex-1 truncate text-zinc-600 dark:text-zinc-300">{p.label}</span>
            <span className="num font-bold">{format(p.value)}</span>
            <span className="num w-10 text-end text-xs text-zinc-500">{Math.round((p.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
