import type { Block, ChairStatus } from './types';

/**
 * Live status of a barber, computed from the clock (same rule on every screen):
 *  - closed : outside opening hours, day off / absent / frozen, or chair closed
 *  - break  : inside a rest / away block, or chair set on break
 *  - open   : otherwise
 * `until` = when it changes next (end of the break, closing time, or opening time).
 */
export type LiveStatus = 'open' | 'break' | 'closed';

export interface StatusInput {
  openAt: number;
  closeAt: number;
  blocks: Block[];
  chair_status: ChairStatus;
  /** present today, not on a day off, not frozen */
  available: boolean;
}

export function liveStatus(b: StatusInput, now = Date.now()): { status: LiveStatus; until: number | null } {
  if (!b.available || b.chair_status === 'closed') return { status: 'closed', until: null };
  if (now < b.openAt) return { status: 'closed', until: b.openAt };
  if (now >= b.closeAt) return { status: 'closed', until: null };
  const blk = b.blocks.find((x) => now >= x.start && now < x.end);
  if (blk) return { status: blk.kind === 'away' ? 'closed' : 'break', until: blk.end };
  if (b.chair_status === 'on_break') return { status: 'break', until: null };
  const next = b.blocks.filter((x) => x.start > now).sort((a, c) => a.start - c.start)[0];
  return { status: 'open', until: next ? Math.min(next.start, b.closeAt) : b.closeAt };
}

/** Shop open right now (by its hours)? */
export function shopOpen(openAt: number, closeAt: number, now = Date.now()) {
  return now >= openAt && now < closeAt;
}
