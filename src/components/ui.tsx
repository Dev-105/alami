'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '@/lib/format';
import { Ico, Icon3D, type IconName, type Tone } from './Icon';

type BtnVariant = 'primary' | 'ghost' | 'danger' | 'soft' | 'success';

const isPromise = (x: unknown): x is Promise<unknown> => !!x && typeof (x as Promise<unknown>).then === 'function';

/** Small inline spinner used by buttons / toggles while an action runs. */
export function MiniSpinner({ className }: { className?: string }) {
  return <span aria-hidden className={cx('inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent', className)} />;
}

/**
 * Tracks one async action: `run(fn)` ignores re-entry while pending
 * (prevents double submits) and exposes `pending` for spinners.
 */
/** How long a control shows its ✓ 'acknowledged' state (still locked) before settling back. */
const SETTLE_MS = 450;

export function usePending() {
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const lock = useRef(false);
  const run = useCallback(<T,>(fn: () => T | Promise<T>): Promise<T | undefined> | T | undefined => {
    if (lock.current) return undefined;
    const r = fn();
    if (!isPromise(r)) return r;
    lock.current = true;
    setPending(true);
    let ok = true;
    return r
      .then(
        (v) => {
          ok = v !== null && v !== false; // handlers return null/false when they swallowed a failure
          return v;
        },
        (e) => {
          ok = false;
          throw e;
        },
      )
      .finally(() => {
        setPending(false);
        if (ok) {
          // near-instant: acknowledged ✓, then a clean settle (still locked → no repeated taps)
          setDone(true);
          setTimeout(() => {
            setDone(false);
            lock.current = false;
          }, SETTLE_MS);
        } else lock.current = false;
      });
  }, []);
  return { pending, done, run };
}

/**
 * Button with built-in double-submit protection: if `onClick` returns a Promise the
 * button disables itself, shows a spinner and ignores further clicks until it settles.
 * `loading` forces the same state (for form submits driven by the parent).
 */
export function Button({
  variant = 'primary',
  size = 'md',
  className,
  loading,
  onClick,
  disabled,
  children,
  ...p
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
  variant?: BtnVariant;
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => unknown;
}) {
  const { pending, done, run } = usePending();
  const busy = pending || !!loading || done;
  // 3D look (globals.css → .btn3d) for solid variants; ghost stays flat.
  const v = {
    primary: 'btn3d btn3d-primary',
    ghost: 'border border-zinc-300 bg-transparent hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800',
    danger: 'btn3d btn3d-danger',
    soft: 'btn3d btn3d-soft',
    success: 'btn3d btn3d-success',
  }[variant];
  const s = { sm: 'min-h-10 px-3 py-2 text-sm', md: 'min-h-12 px-4 py-2.5 text-base', lg: 'min-h-[60px] px-5 py-3.5 text-xl' }[size];
  return (
    <button
      {...p}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      onClick={
        onClick
          ? (e) => {
              if (busy) {
                e.preventDefault();
                return;
              }
              run(() => onClick(e));
            }
          : undefined
      }
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-bold disabled:cursor-not-allowed disabled:opacity-50',
        busy && 'disabled:opacity-80',
        v,
        s,
        className,
      )}
    >
      {done ? <Ico name="check" size={16} className="settle-pop" /> : busy && <MiniSpinner />}
      {children}
    </button>
  );
}

export function Card({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div {...p} className={cx('card', className)} />;
}

export function Field({ label, children, hint }: { label: React.ReactNode; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-zinc-500">{hint}</span>}
    </label>
  );
}

export function Input(p: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={cx('input', p.className)} />;
}

export function Select(p: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...p} className={cx('input', p.className)} />;
}

export function Textarea(p: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...p} className={cx('input min-h-[70px]', p.className)} />;
}

export function Badge({ tone = 'zinc', children, className }: { tone?: 'zinc' | 'amber' | 'green' | 'red' | 'blue' | 'violet'; children: React.ReactNode; className?: string }) {
  const t = {
    zinc: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
    amber: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
    green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
    red: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300',
    blue: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
    violet: 'bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300',
  }[tone];
  return <span className={cx('chip', t, className)}>{children}</span>;
}

/**
 * Unstyled button with the same protection as <Button>: while the Promise returned by
 * onClick is pending it is disabled, shows a spinner (replacing `children` when iconOnly).
 */
export function ActionButton({
  onClick,
  disabled,
  children,
  className,
  iconOnly,
  ...p
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & { onClick: () => unknown; iconOnly?: boolean }) {
  const { pending, done, run } = usePending();
  return (
    <button
      type="button"
      {...p}
      data-done={done || undefined}
      disabled={disabled || pending || done}
      aria-busy={pending || undefined}
      onClick={() => run(onClick)}
      className={cx(className, 'disabled:cursor-not-allowed', !done && 'disabled:opacity-60')}
    >
      {pending ? (
        <MiniSpinner className={iconOnly ? '' : 'me-1'} />
      ) : done ? (
        <Ico name="check" size={14} className={cx('settle-pop text-emerald-500', !iconOnly && 'me-1')} />
      ) : null}
      {!((pending || done) && iconOnly) && children}
    </button>
  );
}

/** Switch; if onChange returns a Promise it locks and shows a spinner in the knob until done. */
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => unknown; label: string; disabled?: boolean }) {
  const { pending, run } = usePending();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-busy={pending || undefined}
      disabled={disabled || pending}
      onClick={() => run(() => onChange(!checked))}
      className="flex min-h-11 items-center gap-2.5 text-base font-bold disabled:cursor-not-allowed disabled:opacity-70"
    >
      <span className={cx('relative h-8 w-14 shrink-0 rounded-full transition', checked ? 'bg-brand-500' : 'bg-zinc-300 dark:bg-zinc-700')}>
        <span className={cx('absolute top-1 flex h-6 w-6 items-center justify-center rounded-full bg-white shadow transition-all', checked ? 'right-1' : 'right-7')}>
          {pending && <MiniSpinner className="h-3 w-3 border-zinc-500 border-t-transparent" />}
        </span>
      </span>
      {label}
    </button>
  );
}

/** locked = an action inside is running: the modal cannot be closed (Esc, backdrop, X) until it ends. */
export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
  locked,
  centered,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children: React.ReactNode;
  wide?: boolean;
  locked?: boolean;
  /** Always centred (phones too) instead of a bottom sheet. */
  centered?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !locked && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose, locked]);

  // Ease out instead of vanishing: keep the last content on screen for the 150 ms exit.
  const [shown, setShown] = useState(open);
  const [leaving, setLeaving] = useState(false);
  const last = useRef<{ title: React.ReactNode; children: React.ReactNode }>({ title, children });
  if (open) last.current = { title, children };
  useEffect(() => {
    if (open) {
      setShown(true);
      setLeaving(false);
      return;
    }
    if (!shown) return;
    setLeaving(true);
    const id = setTimeout(() => {
      setShown(false);
      setLeaving(false);
    }, 150);
    return () => clearTimeout(id);
  }, [open, shown]);
  if (!open && !shown) return null;
  const view = open ? { title, children } : last.current;

  // Rendered at <body> level: a modal opened from the sticky (backdrop-blur) header would
  // otherwise be trapped inside it (backdrop-filter makes the header the box for fixed children).
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      className={cx(
        'fixed inset-0 z-50 flex justify-center bg-black/60',
        centered ? 'modal-safe items-center p-4' : 'items-end p-0 sm:items-center sm:p-4',
        leaving ? 'modal-out pointer-events-none' : 'modal-in',
      )}
      onClick={() => !locked && onClose()}
    >
      <div
        className={cx(
          'w-full overflow-y-auto overscroll-contain bg-white p-5 shadow-xl dark:bg-zinc-900',
          centered ? 'modal-safe-panel rounded-3xl' : 'max-h-[92dvh] rounded-t-3xl sm:rounded-3xl',
          wide ? 'sm:max-w-2xl' : 'sm:max-w-md',
          leaving ? 'panel-out' : 'panel-in',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold">{view.title}</h2>
          <button onClick={onClose} disabled={locked} className="rounded-lg px-2 py-1 text-xl text-zinc-500 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-zinc-800" aria-label="close">
            <Ico name="x" />
          </button>
        </div>
        {view.children}
      </div>
    </div>,
    document.body,
  );
}

export function Stat({ label, value, tone }: { label: React.ReactNode; value: React.ReactNode; tone?: 'red' | 'green' | 'amber' }) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="text-xs font-medium text-zinc-500">{label}</div>
      <div
        className={cx(
          'num mt-1 text-right text-xl font-extrabold',
          tone === 'red' && 'text-red-600 dark:text-red-400',
          tone === 'green' && 'text-emerald-600 dark:text-emerald-400',
          tone === 'amber' && 'text-brand-600 dark:text-brand-400',
        )}
      >
        {value}
      </div>
    </div>
  );
}

export function Spinner() {
  return <div className="mx-auto my-10 h-8 w-8 animate-spin rounded-full border-4 border-zinc-300 border-t-brand-500" />;
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: React.ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto rounded-2xl bg-zinc-200/60 p-1 dark:bg-zinc-900">
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={cx(
            'inline-flex items-center gap-1.5 whitespace-nowrap min-h-12 flex-1 justify-center rounded-xl px-3.5 py-2.5 text-base font-bold transition',
            value === t.id ? 'bg-white shadow dark:bg-zinc-700' : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200',
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Secondary content, closed until tapped: a big row with an icon, a title and (optional) a short figure. */
export function Fold({ icon, tone = 'zinc', title, note, children, open }: { icon: IconName; tone?: Tone; title: React.ReactNode; note?: React.ReactNode; children: React.ReactNode; open?: boolean }) {
  return (
    <details className="card fold" open={open}>
      <summary className="-m-1 flex min-h-12 cursor-pointer list-none items-center gap-3 p-1">
        <Icon3D name={icon} tone={tone} size="sm" />
        <span className="min-w-0 flex-1 text-lg font-extrabold">{title}</span>
        {note != null && <span className="num text-base font-black text-zinc-500">{note}</span>}
        <Ico name="chevron" size={18} className="fold-arrow shrink-0 text-zinc-500" />
      </summary>
      <div className="pt-4">{children}</div>
    </details>
  );
}
