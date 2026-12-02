'use client';
import { alamiConfig } from '@/config/alami.config';

const { snapshotPrefix, outbox: OUTBOX_KEY } = alamiConfig.storageKeys;

export interface Snapshot<T> {
  data: T;
  savedAt: number;
}

/** Save the last successfully loaded data so it can be shown offline. */
export function saveSnapshot<T>(key: string, data: T) {
  try {
    localStorage.setItem(snapshotPrefix + key, JSON.stringify({ data, savedAt: Date.now() }));
  } catch {
    /* quota / private mode – ignore */
  }
}

export function loadSnapshot<T>(key: string): Snapshot<T> | null {
  try {
    const raw = localStorage.getItem(snapshotPrefix + key);
    return raw ? (JSON.parse(raw) as Snapshot<T>) : null;
  } catch {
    return null;
  }
}

export function removeSnapshot(key: string) {
  try {
    localStorage.removeItem(snapshotPrefix + key);
  } catch {
    /* ignore */
  }
}

/** Forget cached views whose key starts with `prefix` (they fetch fresh on next open). */
export function removeSnapshotsWithPrefix(prefix: string) {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(snapshotPrefix + prefix))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}

export function clearSnapshots() {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(snapshotPrefix))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// Outbox: actions done while offline are queued and replayed once online.
// ---------------------------------------------------------------------------
export interface OutboxItem {
  id: string;
  url: string;
  body: unknown;
  createdAt: number;
}

export function getOutbox(): OutboxItem[] {
  try {
    return JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]');
  } catch {
    return [];
  }
}

function setOutbox(items: OutboxItem[]) {
  localStorage.setItem(OUTBOX_KEY, JSON.stringify(items));
  window.dispatchEvent(new Event('alami-outbox'));
}

export function enqueue(url: string, body: unknown) {
  const items = getOutbox();
  items.push({ id: Math.random().toString(36).slice(2), url, body, createdAt: Date.now() });
  setOutbox(items);
}

let flushing = false;
/** Replay queued actions in order. Returns how many were sent. */
export async function flushOutbox(): Promise<number> {
  if (flushing || !navigator.onLine) return 0;
  flushing = true;
  let sent = 0;
  try {
    let items = getOutbox();
    while (items.length) {
      const item = items[0];
      try {
        const res = await fetch(item.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item.body),
        });
        // 4xx = the action is no longer valid (e.g. ticket already done) → drop it.
        if (res.status >= 500) break;
      } catch {
        break; // still offline
      }
      items = items.slice(1);
      setOutbox(items);
      sent++;
    }
  } finally {
    flushing = false;
  }
  return sent;
}
