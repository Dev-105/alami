'use client';
import type { Complaint, Review } from '@/components/admin/shared';

/**
 * Reviews & complaints removed from Supabase stay readable on this phone only (localStorage).
 * Clearing the browser's data or re-installing the app deletes this copy for good.
 */
const KEY = 'alami-feedback-archive';

export type SavedComplaint = Complaint & { barber_name?: string };
export type SavedReview = Review & { barber_name?: string };
export interface FeedbackArchive {
  complaints: SavedComplaint[];
  reviews: SavedReview[];
}

export function readArchive(): FeedbackArchive {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<FeedbackArchive>;
    return { complaints: Array.isArray(a.complaints) ? a.complaints : [], reviews: Array.isArray(a.reviews) ? a.reviews : [] };
  } catch {
    return { complaints: [], reviews: [] };
  }
}

const merge = <T extends { id: string }>(fresh: T[], old: T[]) => {
  const ids = new Set(fresh.map((x) => x.id));
  return [...fresh, ...old.filter((x) => !ids.has(x.id))];
};

/**
 * Add items to the local copy. Returns true only when they can be read back, so the caller
 * never deletes from the server something this phone failed to keep (storage full, private mode).
 */
export function saveToArchive(add: FeedbackArchive): boolean {
  const old = readArchive();
  const next = { complaints: merge(add.complaints, old.complaints), reviews: merge(add.reviews, old.reviews) };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    return false;
  }
  const back = readArchive();
  const has = (rows: { id: string }[], want: { id: string }[]) => {
    const ids = new Set(rows.map((x) => x.id));
    return want.every((x) => ids.has(x.id));
  };
  return has(back.complaints, add.complaints) && has(back.reviews, add.reviews);
}
