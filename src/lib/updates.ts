'use client';
import { useEffect, useState } from 'react';

/**
 * "New updates are ready" flag for the manual refresh buttons (no polling, no extra request).
 * Raised by things the app already learns for free:
 *  - a push notification reaching an open tab (new client, call, money movement…)
 *  - coming back online after being offline
 *  - the day changing at 00:00 while the screen stays open
 * Every RefreshButton blinks while it is raised; it is lowered when a refresh is done.
 */
const EVENT = 'alami-updates';
let pending = false;

export function markUpdates() {
  if (pending) return;
  pending = true;
  window.dispatchEvent(new Event(EVENT));
}

export function clearUpdates() {
  if (!pending) return;
  pending = false;
  window.dispatchEvent(new Event(EVENT));
}

export function useUpdatesPending(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const sync = () => setOn(pending);
    sync();
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, []);
  return on;
}

/** Raise the flag on online-again and at midnight (mounted once in Providers). */
export function watchForUpdates(): () => void {
  const online = () => markUpdates();
  window.addEventListener('online', online);
  const now = new Date();
  const msToMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5).getTime() - now.getTime();
  const id = window.setTimeout(markUpdates, msToMidnight);
  return () => {
    window.removeEventListener('online', online);
    window.clearTimeout(id);
  };
}
