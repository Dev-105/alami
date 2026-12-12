import { randomInt } from 'crypto';
import { alamiConfig } from '@/config/alami.config';
import { db } from './supabase';
import { getBarber, getBranch, loadBarberDay, today } from './data';
import { getFeatures } from './features';
import { messages, notify } from './push';

const MIN = 60_000;

export interface AttendanceRow {
  id: string;
  barber_id: string;
  work_date: string;
  scheduled_at: string;
  check_in_at: string;
  minutes: number;
  kind: 'on_time' | 'late' | 'early';
  amount: number;
  refund_due_at: string | null;
  refunded_at: string | null;
}

/** Late / early, measured from the barber's own start time. */
export function punctuality(now: number, scheduledAt: number): { kind: AttendanceRow['kind']; minutes: number } {
  const c = alamiConfig.attendance;
  const minutes = Math.round((now - scheduledAt) / MIN);
  return { minutes, kind: minutes > c.lateAfterMinutes ? 'late' : minutes <= -c.earlyFromMinutes ? 'early' : 'on_time' };
}

/**
 * First sign of work of the day (the "بديت الخدمة" button, or the first call / start / walk-in).
 * Does nothing when the owner's switch is OFF, on a day off, or outside the barber's day.
 * Late → small hold, given back the same day. Early → small bonus, kept.
 */
export async function checkIn(barberId: string): Promise<boolean> {
  if (!(await getFeatures()).attendance) return false;
  const barber = await getBarber(barberId);
  const day = await loadBarberDay(barber, await getBranch(barber.branch_id), today());
  const now = Date.now();
  const c = alamiConfig.attendance;
  if (day.dayOff || now < day.openAt - c.checkInOpensHours * 60 * MIN || now >= day.closeAt) return false;
  const { kind, minutes } = punctuality(now, day.openAt);
  const [lo, hi] = kind === 'late' ? c.lateHoldDh : c.earlyBonusDh;
  const amount = kind === 'on_time' ? 0 : lo + randomInt(hi - lo + 1);
  const due = Math.min(now + c.refundAfterHours * 60 * MIN, day.closeAt);
  const r = await db().rpc('attendance_check_in', {
    p_barber: barberId,
    p_date: day.date,
    p_scheduled: new Date(day.openAt).toISOString(),
    p_in: new Date(now).toISOString(),
    p_kind: kind,
    p_minutes: minutes,
    p_amount: amount,
    p_refund_due: new Date(due).toISOString(),
  });
  if (r.error) {
    console.error('[alami] check-in', r.error.message); // migration 016 not run: never blocks the work
    return false;
  }
  if (r.data === true && amount > 0) await notify({ barberId }, messages.attendance(kind === 'late' ? 'late' : 'early', amount), `att:${barberId}:${day.date}`);
  return r.data === true;
}

/** Give the late holds back: the ones that are due, or one barber's right now. */
export async function refundLate(barberId?: string, force = false): Promise<number> {
  const r = await db().rpc('attendance_refund', { p_barber: barberId ?? null, p_force: force });
  return r.error ? 0 : Number(r.data ?? 0);
}

export async function todayAttendance(barberId: string): Promise<AttendanceRow | null> {
  const r = await db().from('attendance').select('*').eq('barber_id', barberId).eq('work_date', today()).maybeSingle();
  return r.error ? null : (r.data as AttendanceRow | null);
}
