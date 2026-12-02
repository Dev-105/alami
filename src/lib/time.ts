import { alamiConfig } from '@/config/alami.config';

const TZ = alamiConfig.timeZone;

/** '+01:00' / '-02:30' / '60' → minutes; 'auto' / invalid → null (use the tz database). */
function parseOffset(v: string): number | null {
  const s = String(v ?? '').trim();
  const m = /^([+-])?(\d{1,2})(?::?(\d{2}))?$/.exec(s);
  if (m && s.includes(':')) return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
  if (/^[+-]?\d+$/.test(s)) return Number(s);
  return null;
}
/** Fixed shop offset (minutes) shared by server and browsers – see alamiConfig.utcOffset. */
const FIXED = parseOffset(alamiConfig.utcOffset);

const partsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function parts(d: Date) {
  if (FIXED !== null) {
    const x = new Date(d.getTime() + FIXED * 60_000);
    return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate(), hh: x.getUTCHours(), mm: x.getUTCMinutes(), ss: x.getUTCSeconds() };
  }
  const o: Record<string, number> = {};
  for (const p of partsFmt.formatToParts(d)) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return { y: o.year, m: o.month, d: o.day, hh: o.hour === 24 ? 0 : o.hour, mm: o.minute, ss: o.second };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** YYYY-MM-DD of `d` in the shop's time zone. */
export function localDate(d: Date = new Date()): string {
  const p = parts(d);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

/** Business date: like localDate but the day only changes at alamiConfig.businessDayStartsAt. */
export function businessDate(d: Date = new Date()): string {
  return localDate(new Date(d.getTime() - timeToMin(alamiConfig.businessDayStartsAt) * 60_000));
}

export function addDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** 0 = Sunday … 6 = Saturday */
export function dowOf(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Minutes since local midnight. */
export function minutesOfDay(d: Date = new Date()): number {
  const p = parts(d);
  return p.hh * 60 + p.mm;
}

function offsetMs(d: Date): number {
  if (FIXED !== null) return FIXED * 60_000;
  const p = parts(d);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss);
  return asUtc - Math.floor(d.getTime() / 1000) * 1000;
}

/** Local date + minutes-of-day → absolute Date. */
export function zonedTime(dateStr: string, minutes: number): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  const off1 = offsetMs(new Date(guess));
  let res = guess - off1;
  const off2 = offsetMs(new Date(res));
  if (off2 !== off1) res = guess - off2;
  return new Date(res);
}

/** '09:30' or '09:30:00' → 570 */
export function timeToMin(t: string | null | undefined): number {
  if (!t) return 0;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + (m || 0);
}

export function minToTime(min: number): string {
  const h = Math.floor(min / 60) % 24;
  return `${pad(h)}:${pad(min % 60)}`;
}

/** Format any instant as HH:MM in the shop's time zone. */
export function fmtTime(v: number | string | Date | null | undefined): string {
  if (v === null || v === undefined || v === '') return '--:--';
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return '--:--';
  const p = parts(d);
  return `${pad(p.hh)}:${pad(p.mm)}`;
}

export function fmtDateTime(v: number | string | Date): string {
  const d = v instanceof Date ? v : new Date(v);
  return `${localDate(d)} ${fmtTime(d)}`;
}

/** Start of ISO week (Monday) for a local date string. */
export function weekStart(dateStr: string): string {
  const dow = dowOf(dateStr);
  return addDays(dateStr, -((dow + 6) % 7));
}

export function monthStart(dateStr: string): string {
  return dateStr.slice(0, 8) + '01';
}
