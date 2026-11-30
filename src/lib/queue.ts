import { alamiConfig } from '@/config/alami.config';
import type { Block, TicketStatus } from './types';

const MIN = 60_000;

export interface EstTicket {
  id: string;
  status: TicketStatus;
  sort_at: string;
  requested_slot_at: string | null;
  duration_minutes: number;
  started_at: string | null;
}

export interface Estimate {
  startAt: number;
  endAt: number;
  earlyAt: number;
  beyondClosing: boolean;
  /** 0 = in the chair, 1 = next, … */
  position: number;
}

export interface EstimateResult {
  ordered: string[];
  estimates: Record<string, Estimate>;
  /** When the barber should be free after the whole queue. */
  queueEndsAt: number;
  waitingCount: number;
}

/** Push a start time past any block it would overlap. */
export function pushPastBlocks(start: number, durMs: number, blocks: Block[]): number {
  let s = start;
  let moved = true;
  while (moved) {
    moved = false;
    for (const b of blocks) {
      if (s < b.end && s + durMs > b.start) {
        s = b.end;
        moved = true;
      }
    }
  }
  return s;
}

export function sortTickets<T extends EstTicket>(tickets: T[]): T[] {
  const rank = (s: TicketStatus) => (s === 'in_service' ? 0 : s === 'called' ? 1 : 2);
  return [...tickets].sort((a, b) => {
    const r = rank(a.status) - rank(b.status);
    if (r !== 0) return r;
    const ka = new Date(a.requested_slot_at ?? a.sort_at).getTime();
    const kb = new Date(b.requested_slot_at ?? b.sort_at).getTime();
    return ka - kb;
  });
}

/**
 * Pure queue estimator shared by server + client.
 * Durations are estimates (30–45 min), so times are "approximately".
 */
export function estimateQueue(input: {
  tickets: EstTicket[];
  now: number;
  openAt: number;
  closeAt: number;
  blocks: Block[];
}): EstimateResult {
  const { now, openAt, closeAt, blocks } = input;
  const { serviceMinMinutes, overrunPadMinutes } = alamiConfig.timing;
  const active = sortTickets(input.tickets.filter((t) => ['waiting', 'called', 'in_service'].includes(t.status)));
  const estimates: Record<string, Estimate> = {};

  let cursor = Math.max(now, openAt);
  let firstEarly = cursor;
  let position = 0;

  const inService = active.find((t) => t.status === 'in_service');
  if (inService) {
    const started = inService.started_at ? new Date(inService.started_at).getTime() : now;
    let end = started + inService.duration_minutes * MIN;
    if (end <= now) end = now + overrunPadMinutes * MIN;
    estimates[inService.id] = { startAt: started, endAt: end, earlyAt: started, beyondClosing: false, position: 0 };
    cursor = Math.max(cursor, end);
    // If the current client finishes as fast as the minimum estimate:
    firstEarly = Math.max(now, started + serviceMinMinutes * MIN);
  }

  let prevStart: number | null = null;
  for (const t of active) {
    if (t === inService) continue;
    position += 1;
    const dur = t.duration_minutes * MIN;
    const slot = t.requested_slot_at ? new Date(t.requested_slot_at).getTime() : 0;
    let start = Math.max(cursor, slot);
    start = pushPastBlocks(start, dur, blocks);
    const end = start + dur;

    let early = prevStart ?? firstEarly;
    early = Math.min(early, start);
    if (slot) early = Math.max(early, Math.min(slot, start));
    early = pushPastBlocks(Math.max(early, now), 0, blocks);
    if (early > start) early = start;

    estimates[t.id] = { startAt: start, endAt: end, earlyAt: early, beyondClosing: start >= closeAt, position };
    prevStart = start;
    cursor = end;
  }

  return {
    ordered: active.map((t) => t.id),
    estimates,
    queueEndsAt: cursor,
    waitingCount: active.filter((t) => t.status !== 'in_service').length,
  };
}

/** Where a NEW client of `durationMin` would land at the end of the queue. */
export function nextStartFor(queueEndsAt: number, now: number, openAt: number, durationMin: number, blocks: Block[]): number {
  return pushPastBlocks(Math.max(queueEndsAt, now, openAt), durationMin * MIN, blocks);
}

export function clampDuration(totalMinutes: number): number {
  const { serviceDefaultMinutes } = alamiConfig.timing;
  if (!totalMinutes || totalMinutes <= 0) return serviceDefaultMinutes;
  return Math.round(totalMinutes);
}
