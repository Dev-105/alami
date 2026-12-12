'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { alamiConfig } from '@/config/alami.config';
import { businessDate } from './time';
import { apiGet, ApiError } from './api';
import { flushOutbox, getOutbox, loadSnapshot, saveSnapshot } from './offline';
import { smoothUpdate } from './smooth';
import { clearUpdates } from './updates';

export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/** Re-render every `ms` (for live countdowns / "now" lines). */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export function useOutboxCount(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const read = () => setN(getOutbox().length);
    read();
    window.addEventListener('alami-outbox', read);
    window.addEventListener('storage', read);
    return () => {
      window.removeEventListener('alami-outbox', read);
      window.removeEventListener('storage', read);
    };
  }, []);
  return n;
}

interface LiveOpts {
  /** localStorage snapshot key – enables cached view (offline + instant render). */
  snapshotKey?: string;
  /** Refresh by itself every 10 minutes while the screen is open (default true). */
  auto?: boolean;
}

const AUTO_MS = alamiConfig.timing.autoRefreshMinutes * 60_000;
/** Screens already fetched since the app was opened (emptied when the app is closed or reloaded). */
const opened = new Set<string>();

const FETCHED_PREFIX = 'alami-fetched:';
const readFetchedAt = (key?: string) => {
  if (!key) return 0;
  try {
    return Number(localStorage.getItem(FETCHED_PREFIX + key)) || 0;
  } catch {
    return 0;
  }
};
const writeFetchedAt = (key: string | undefined, at: number) => {
  if (!key) return;
  try {
    localStorage.setItem(FETCHED_PREFIX + key, String(at));
  } catch {
    /* ignore */
  }
};
/**
 * Store data another request already returned as a screen's fresh cached copy, so that
 * screen opens instantly without fetching it again (e.g. the ticket returned with a booking).
 */
export function primeSnapshot<T>(key: string, data: T) {
  saveSnapshot(key, data);
  writeFetchedAt(key, Date.now());
  opened.add(key);
}

/**
 * Screen data with one simple rule everywhere:
 *   1. opening the app (or reopening it after it was closed) → one fetch per screen
 *   2. then every 10 minutes while the app is in front; coming back from the background
 *      later than that fetches at once
 * plus the refresh button, and a reload after the user's own actions. The saved copy is shown
 * instantly while fetching, and when there is no connection.
 *
 * Returns `fetchedAt` (last successful fetch) and `freshAt` (set when a fetch the user can
 * see brought new data) so screens can show "fresh data fetched" feedback.
 */
export function useLiveData<T>(url: string | null, opts: LiveOpts = {}) {
  const { snapshotKey, auto = true } = opts;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const [fromCache, setFromCache] = useState<number | null>(null);
  const [fetchFailed, setFetchFailed] = useState(false);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [freshAt, setFreshAt] = useState(0);
  const online = useOnline();
  const urlRef = useRef(url);
  urlRef.current = url;
  const fetchedRef = useRef(0);
  const triedRef = useRef(0); // last attempt, also a failed one: errors never cause a retry storm
  const inFlight = useRef(false);
  const hadData = useRef(false);
  const again = useRef(false);
  const loadRef = useRef<((notify?: boolean) => Promise<void>) | null>(null);

  const load = useCallback(
    async (notify = false) => {
      const u = urlRef.current;
      if (!u) return;
      if (inFlight.current) {
        again.current = true; // run once more when the current fetch ends (e.g. reload after an edit)
        return;
      }
      inFlight.current = true;
      triedRef.current = Date.now();
      try {
        const d = await apiGet<T>(u);
        const now = Date.now();
        if (urlRef.current !== u) {
          // the user moved on (e.g. switched barber wallet) → cache it, but never paint it over the new view
          if (snapshotKey) saveSnapshot(snapshotKey, d);
          return;
        }
        // Swapping data the user is already looking at (after an action / refresh): settle it in
        // smoothly (short cross-fade, rows glide) instead of an abrupt jump. First paint stays instant.
        smoothUpdate(() => {
          setData(d);
          setError(null);
          setFetchFailed(false);
          setFromCache(null);
          setFetchedAt(now);
          if (notify) setFreshAt(now);
        }, hadData.current);
        hadData.current = true;
        fetchedRef.current = now;
        clearUpdates();
        if (snapshotKey) {
          saveSnapshot(snapshotKey, d);
          writeFetchedAt(snapshotKey, now);
        }
      } catch (e) {
        const err = e instanceof ApiError ? e : new ApiError('ERROR', 0);
        if (urlRef.current !== u) return; // stale request: its error must not show on the new view
        if (err.code === 'OFFLINE') {
          setFetchFailed(true);
          if (snapshotKey) {
            const snap = loadSnapshot<T>(snapshotKey);
            if (snap) {
              setData((cur) => cur ?? snap.data);
              setFromCache(snap.savedAt);
            }
          }
        } else setError(err);
      } finally {
        inFlight.current = false;
        setLoading(false);
        if (again.current) {
          again.current = false;
          void loadRef.current?.(false);
        }
      }
    },
    [snapshotKey],
  );

  loadRef.current = load;
  const reload = useCallback(() => load(false), [load]);

  // Opening a screen: the saved copy at once, then one fetch – unless this screen was already
  // fetched since the app was opened and is still fresh (moving between sections costs nothing).
  useEffect(() => {
    const key = snapshotKey ?? url ?? '';
    let cachedAt = 0;
    // new view (url changed): start clean – no error / offline state carried over from the previous one
    setError(null);
    setFetchFailed(false);
    setFromCache(null);
    const snap = snapshotKey ? loadSnapshot<T>(snapshotKey) : null;
    if (snapshotKey) setData(snap ? snap.data : null);
    if (snap) cachedAt = readFetchedAt(snapshotKey);
    fetchedRef.current = cachedAt;
    triedRef.current = cachedAt;
    setFetchedAt(cachedAt);
    const sameDay = cachedAt > 0 && businessDate(new Date(cachedAt)) === businessDate();
    if (opened.has(key) && sameDay && Date.now() - cachedAt < AUTO_MS) {
      setLoading(false);
      return;
    }
    opened.add(key);
    setLoading(true);
    load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, snapshotKey]);

  // Every 10 minutes, only while the app is in front.
  useEffect(() => {
    if (!auto) return;
    const due = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      if (Date.now() - Math.max(fetchedRef.current, triedRef.current) >= AUTO_MS) load(true);
    };
    const id = setInterval(due, 15_000); // a local clock check – no request until it is due
    document.addEventListener('visibilitychange', due);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', due);
    };
  }, [load, auto]);

  // Back online: send the actions made offline, then refresh once if something was sent or missing.
  const wasOnline = useRef(true);
  useEffect(() => {
    if (online && !wasOnline.current) {
      flushOutbox().then((sent) => {
        if (sent > 0 || fetchFailed) load(false);
      });
    }
    wasOnline.current = online;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, load]);

  /** Refresh button (no waiting time; a double tap counts once). */
  const refresh = useCallback((): Promise<void> => {
    if (inFlight.current || Date.now() - fetchedRef.current < 3000) return Promise.resolve();
    setLoading(true);
    return load(true);
  }, [load]);

  return {
    data,
    setData,
    error,
    loading,
    offline: !online || fetchFailed,
    fromCache,
    refresh,
    /** Fetch after the user changed something. */
    reload,
    fetchedAt,
    freshAt,
  };
}
