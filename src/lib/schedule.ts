import type { Barber, Block, Branch, DayOff, ScheduleRule, SpecialOffer } from './types';
import { dowOf, timeToMin, zonedTime } from './time';

/** Is the rule in force on a given local date? */
export function ruleAppliesOn(rule: ScheduleRule, dateStr: string): boolean {
  if (!rule.is_active) return false;
  if (rule.effective_from > dateStr) return false;
  if (rule.effective_to && rule.effective_to < dateStr) return false;
  if (rule.days_of_week && rule.days_of_week.length && !rule.days_of_week.includes(dowOf(dateStr))) return false;
  return true;
}

/** Shop open / close instants for a local date. */
export function dayBounds(branch: Pick<Branch, 'open_time' | 'close_time'>, dateStr: string) {
  const open = timeToMin(branch.open_time);
  const close = timeToMin(branch.close_time);
  const openAt = zonedTime(dateStr, open).getTime();
  let closeAt = zonedTime(dateStr, close).getTime();
  // closing after midnight (e.g. 10:00 → 01:00) belongs to the same business day
  if (close <= open) closeAt += 24 * 60 * 60_000;
  return { openAt, closeAt };
}

/** Break / away blocks for a barber on a local date (sorted, epoch ms). */
export function blocksFor(rules: ScheduleRule[], branch: Pick<Branch, 'open_time' | 'close_time'>, dateStr: string): Block[] {
  const { closeAt } = dayBounds(branch, dateStr);
  const out: Block[] = [];
  for (const r of rules) {
    if (!ruleAppliesOn(r, dateStr)) continue;
    const start = zonedTime(dateStr, timeToMin(r.start_time)).getTime();
    if (r.kind === 'away_until_close') {
      if (start < closeAt) out.push({ start, end: closeAt, kind: 'away', label: r.label });
    } else if (r.end_time) {
      out.push({ start, end: zonedTime(dateStr, timeToMin(r.end_time)).getTime(), kind: 'break', label: r.label });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

type Hours = Pick<Branch, 'open_time' | 'close_time'>;

/** The timeframe the owner allows this barber (the salon's hours when not set). */
export function barberFrame(b: Pick<Barber, 'work_start' | 'work_end'>, branch: Hours): Hours {
  return { open_time: (b.work_start || branch.open_time).slice(0, 5), close_time: (b.work_end || branch.close_time).slice(0, 5) };
}

/** Minutes after the frame opens (a frame may end after midnight, e.g. 12:00 → 01:00). */
const fromOpen = (t: string, open: string) => (timeToMin(t) - timeToMin(open) + 1440) % 1440;
const frameLength = (f: Hours) => fromOpen(f.close_time, f.open_time) || 1440;

/** Is start → end a real shift inside the owner's timeframe? */
export function insideFrame(start: string, end: string, f: Hours): boolean {
  const s = fromOpen(start, f.open_time);
  const e = fromOpen(end, f.open_time) || 1440;
  return s < e && e <= frameLength(f);
}

/** Hours on a date: what the barber chose for that weekday, as long as the owner's timeframe allows it. */
export function barberHours(b: Pick<Barber, 'work_start' | 'work_end' | 'day_hours'>, branch: Hours, dateStr: string): Hours {
  const frame = barberFrame(b, branch);
  const own = b.day_hours?.pin?.date === dateStr ? b.day_hours.pin.h : b.day_hours?.days?.[dowOf(dateStr)];
  return own && insideFrame(own[0], own[1], frame) ? { open_time: own[0], close_time: own[1] } : frame;
}

/** Day off on a date: a planned leave, or a weekday the barber does not work (id 'weekly'). */
export function barberDayOff(b: Pick<Barber, 'id' | 'work_days' | 'extra_work_date'>, daysOff: DayOff[], dateStr: string): DayOff | undefined {
  const planned = isDayOff(daysOff, dateStr);
  if (planned) return planned;
  if (!b.work_days?.length || b.work_days.includes(dowOf(dateStr)) || b.extra_work_date === dateStr) return undefined;
  return { id: 'weekly', barber_id: b.id, start_date: dateStr, end_date: dateStr, reason: null } as DayOff;
}

export function isDayOff(daysOff: DayOff[], dateStr: string): DayOff | undefined {
  return daysOff.find((d) => d.start_date <= dateStr && d.end_date >= dateStr);
}

/** Offers valid on a date; `activeNow` adds the time-window check. */
export function offerValidOn(o: SpecialOffer, dateStr: string): boolean {
  if (!o.is_active) return false;
  if (o.valid_from && o.valid_from > dateStr) return false;
  if (o.valid_to && o.valid_to < dateStr) return false;
  if (o.days_of_week && o.days_of_week.length && !o.days_of_week.includes(dowOf(dateStr))) return false;
  return true;
}

export function offerActiveAt(o: SpecialOffer, dateStr: string, minuteOfDay: number): boolean {
  if (!offerValidOn(o, dateStr)) return false;
  if (o.start_time && minuteOfDay < timeToMin(o.start_time)) return false;
  if (o.end_time && minuteOfDay >= timeToMin(o.end_time)) return false;
  return true;
}
