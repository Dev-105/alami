'use client';
import { createContext, useContext, useEffect, useRef } from 'react';
import type { BankKey, BankLang } from './strings';
import { addDays, businessDate } from '@/lib/time';
import { cx } from '@/lib/format';

/* ------------------------------------------------------------------ data */
export interface Movement {
  id: string;
  type: string;
  amount: number;
  balance_after: number;
  reason: string | null;
  created_at: string;
}
export interface Mate {
  id: string;
  display_name: string;
  branch: { name: string } | null;
}
export interface BankData {
  ownerMode: boolean;
  name: string;
  chair: number;
  salon: string;
  balance: number;
  savings: number;
  payoutMode: 'daily' | 'weekly' | 'monthly';
  totals: Record<'dayIn' | 'dayOut' | 'weekIn' | 'weekOut' | 'monthIn' | 'monthOut', number>;
  movements: Movement[];
  more: boolean;
  barbers: Mate[];
  due: { id: string; amount: number; created_at: string }[];
}

/* ------------------------------------------------------------------ context */
export interface Bank {
  b: (key: BankKey, vars?: Record<string, string | number>) => string;
  lang: BankLang;
  setLang: (l: BankLang) => void;
  theme: 'dark' | 'light';
  setTheme: (t: 'dark' | 'light') => void;
  hidden: boolean;
  setHidden: (h: boolean) => void;
}
export const BankCtx = createContext<Bank | null>(null);
export const useBank = () => useContext(BankCtx)!;

/* ------------------------------------------------------------------ icons (thin line, one family) */
const P = {
  bell: 'M18 16V11a6 6 0 1 0-12 0v5l-1.6 2h15.2L18 16ZM10 20.5a2.2 2.2 0 0 0 4 0',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6Z',
  eyeOff: 'M3 3l18 18M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z',
  out: 'M7 17 17 7M9 7h8v8',
  in: 'M17 7 7 17M15 17H7V9',
  // drawn for right-to-left; `bk-flip` mirrors these two in French
  back: 'M4 12h16M14 6l6 6-6 6',
  next: 'M14.5 5.5 8 12l6.5 6.5',
  history: 'M5 8a8 8 0 1 1-1 4M4.5 3.5V8H9M12 8v4.5l3 1.8',
  home: 'M4 11 12 4l8 7v9h-5.5v-5.5h-5V20H4v-9Z',
  wallet: 'M4 7.5A2.5 2.5 0 0 1 6.5 5H17v3M4 7.5V17a2.5 2.5 0 0 0 2.5 2.5H20V8H5M16 13.8h.01',
  list: 'M6 3.5h12v17l-3-2-3 2-3-2-3 2v-17ZM9 8.5h6M9 12.5h6',
  grid: 'M4.5 4.5H10V10H4.500zM14 4.5h5.5V10H14zM4.5 14H10v5.5H4.5zM14 14h5.5v5.5H14z',
  swap: 'M4 8.5h14M14.5 5 18 8.5 14.5 12M20 15.5H6M9.5 12 6 15.5 9.5 19',
  cash: 'M3 7h18v10H3zM12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM6.5 12h.01M17.5 12h.01',
  gear: 'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4ZM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M5.6 18.4l2.2-2.2M16.2 7.8l2.2-2.2',
  star: 'm12 4 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8L12 4Z',
  x: 'M6 6l12 12M18 6 6 18',
  check: 'M4.5 12.5 10 18 19.5 7',
  refresh: 'M19 8a8 8 0 1 0 1 4M19.5 3.500V8H15',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3c3.5 4 3.5 14 0 18M12 3c-3.5 4-3.5 14 0 18',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  phone: 'M7.5 3h9v18h-9zM11 18h2',
  logout: 'M14 5H5v14h9M10 12h10M17 9l3 3-3 3',
  piggy: 'M5 20h14M7 20v-6M12 20V9M17 20V4',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20a7.5 7.5 0 0 1 15 0',
  users: 'M9 11.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3.5 18.5a5.5 5.5 0 0 1 11 0M15.5 5.8a3 3 0 0 1 0 5.500M17 13.700a5.5 5.5 0 0 1 3.5 4.8',
  finger: 'M6.5 18c.7-1.7 1-3.7 1-6a4.5 4.5 0 0 1 9 0c0 1.7-.1 3.3-.4 4.800M12 12c0 3-.5 5.7-1.5 8M14.7 19.500l-.4 1.200M4.5 14.500c.3-.8.4-1.6.4-2.500a7.1 7.1 0 0 1 12.2-5M19 9.700c.1.7.2 1.5.2 2.3 0 1.5-.1 3-.3 4.400M9.8 12a2.2 2.2 0 0 1 4.4 0',
  shop: 'M4 10v10h16V10M3 10l2-6h14l2 6H3ZM9.5 20v-5.5h5V20',
} as const;
export type LineName = keyof typeof P;
export function Line({ n, size = 24, className, fill }: { n: LineName; size?: number; className?: string; fill?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={cx('shrink-0', className)}>
      <path d={P[n]} />
    </svg>
  );
}

/* ------------------------------------------------------------------ small parts */
/** Big units with raised cents (57,86 DH); respects "hide amounts". */
export function Amount({ n, sign, className, always }: { n: number; sign?: boolean; className?: string; always?: boolean }) {
  const { hidden } = useBank();
  if (hidden && !always) return <span className={cx('bk-amt', className)}>•••• DH</span>;
  const v = Math.round(Math.abs(n) * 100);
  const whole = String(Math.floor(v / 100)).replace(/\B(?=(\d{3})+$)/g, ' ');
  return (
    <span className={cx('bk-amt', className)}>
      {n < 0 ? '-' : sign && n > 0 ? '+' : ''}
      {whole},<sup>{String(v % 100).padStart(2, '0')} DH</sup>
    </span>
  );
}

export function Sheet({ onClose, locked, children }: { onClose: () => void; locked?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="bk-sheet"
      onCancel={(e) => locked && e.preventDefault()}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && !locked && ref.current?.close()}
    >
      <div className="bk-sheet-in">{children}</div>
    </dialog>
  );
}

export function Seg<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, string][] }) {
  return (
    <div className="bk-seg" role="group">
      {items.map(([id, label]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Head({ title, onBack, children }: { title: string; onBack: () => void; children?: React.ReactNode }) {
  const { b } = useBank();
  return (
    <div className="flex items-center">
      <button type="button" className="bk-icon" style={{ marginInlineStart: -10 }} aria-label={b('back')} onClick={onBack}>
        <Line n="back" size={28} className="bk-flip" />
      </button>
      <h1 className="flex-1 text-center text-[1.4rem] font-extrabold">{title}</h1>
      <div className="grid min-w-12 justify-items-end">{children}</div>
    </div>
  );
}

const LOCALE: Record<BankLang, string> = { darja: 'ar-MA-u-nu-latn', ar: 'ar-MA-u-nu-latn', fr: 'fr-FR' };
export function dateText(date: string, lang: BankLang, b: Bank['b']) {
  if (date === businessDate()) return b('today');
  if (date === addDays(businessDate(), -1)) return b('yesterday');
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(LOCALE[lang], { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

const MOVES = ['commission', 'price_edit', 'deduction', 'rollover_save', 'rollover_release', 'bonus', 'reimbursement', 'credit_hold', 'credit_paid', 'late_hold', 'late_refund', 'early_bonus', 'transfer_out', 'transfer_in', 'owner_handover', 'handover_return'];
export const moveKey = (type: string) => (MOVES.includes(type) ? type : type.endsWith('_payout') ? 'payout' : 'commission') as BankKey;

export function MoveRow({ m }: { m: Movement }) {
  const { b, lang } = useBank();
  const n = Number(m.amount);
  // automatic notes ("18 min") add nothing for the barber
  const why = m.reason && !['late_hold', 'early_bonus'].includes(m.type) ? m.reason : '';
  return (
    <div className="bk-row">
      <span className={cx('bk-arrow', n > 0 && 'bk-arrow-in')}>
        <Line n={n > 0 ? 'in' : 'out'} size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">
          {b(moveKey(m.type))}
          {why && ` · ${why}`}
        </div>
        <div className="bk-soft text-sm">{dateText(businessDate(new Date(m.created_at)), lang, b)}</div>
      </div>
      <Amount n={n} sign className={cx('text-[1.1rem]', n > 0 && 'bk-ok')} />
    </div>
  );
}
