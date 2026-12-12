import { alamiConfig } from '@/config/alami.config';
import type { Block } from './types';

const MIN = 60_000;
const ms = (v: string | null | undefined) => (v ? new Date(v).getTime() : 0);

export interface FlowTicket {
  id: string;
  status: string;
  created_at?: string | null;
  sort_at: string;
  requested_slot_at: string | null;
  base_estimated_at: string | null;
  started_at: string | null;
  called_at: string | null;
  grace_minutes?: number | null;
  duration_minutes: number;
}

export type FlowStep =
  | { id: string; do: 'alert_finish' | 'complete' | 'alert_start' | 'close' | 'alert_grace' };

/**
 * Pure rules for a forgotten "بدا" / "سالا" (one barber, one day). `tickets` in queue order.
 *  - in the chair: alert after the expected end, then completed by the app
 *  - first in line with an empty chair: alert after the expected start, then taken out of the
 *    queue WITHOUT recording money (nobody confirmed that the customer was served)
 * Never more than the head of the line is judged, unless it was itself just closed.
 */
export function flowSteps(input: {
  now: number;
  openAt: number;
  closeAt: number;
  blocks: Block[];
  /** last time this barber finished somebody / somebody did not show up (0 = not yet today) */
  lastActivityAt: number;
  onBreak: boolean;
  working: boolean;
  tickets: FlowTicket[];
}): FlowStep[] {
  const c = alamiConfig.autoFlow;
  const { now, openAt, closeAt, blocks } = input;
  const out: FlowStep[] = [];
  const chair = input.tickets.find((t) => t.status === 'in_service');
  if (chair) {
    const end = (ms(chair.started_at) || now) + chair.duration_minutes * MIN;
    if (now >= end + c.finishAfterMinutes * MIN) out.push({ id: chair.id, do: 'complete' });
    else if (now >= end + c.finishAlertMinutes * MIN) out.push({ id: chair.id, do: 'alert_finish' });
    return out; // the chair is busy: nobody else is late because of the barber's buttons
  }
  const inBreak = blocks.some((b) => b.kind === 'break' && now >= b.start && now < b.end);
  // resting: the line simply waits (until closing time)
  if ((inBreak || input.onBreak) && now < closeAt) return out;

  for (const t of input.tickets) {
    if (t.status === 'called') {
      const left = ms(t.called_at) + (t.grace_minutes ?? alamiConfig.timing.graceMinutes) * MIN - now;
      if (left > 0 && left <= c.graceAlertMinutes * MIN) out.push({ id: t.id, do: 'alert_grace' });
      return out; // the grace period decides what happens next
    }
    if (t.status !== 'waiting') continue;
    const planned = Math.max(ms(t.base_estimated_at) || ms(t.requested_slot_at) || ms(t.sort_at), ms(t.created_at), openAt, input.lastActivityAt);
    // a rest that ended after the planned time pushes the turn back
    const due = blocks.filter((b) => b.kind === 'break' && b.end <= now && b.end > planned).reduce((m, b) => Math.max(m, b.end), planned);
    if (now >= due + (t.duration_minutes + c.closeAfterMinutes) * MIN) {
      out.push({ id: t.id, do: 'close' });
      continue; // look at the next one too
    }
    if (input.working && now >= due + c.startAlertMinutes * MIN) out.push({ id: t.id, do: 'alert_start' });
    return out;
  }
  return out;
}
