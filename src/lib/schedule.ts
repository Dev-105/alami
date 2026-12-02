import type { Block, Branch, DayOff, ScheduleRule, SpecialOffer } from './types';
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
