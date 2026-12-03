'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { alamiConfig } from '@/config/alami.config';
import { businessDate } from './time';
import { apiGet, ApiError } from './api';
import { flushOutbox, getOutbox, loadSnapshot, saveSnapshot } from './offline';
import { smoothUpdate } from './smooth';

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

/** Cooldown timer: start() blocks for `seconds`. */
export function useCooldown(seconds: number = alamiConfig.timing.refreshCooldownSeconds) {
  const [until, setUntil] = useState(0);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!until) return;
    const id = setInterval(() => {
      if (Date.now() >= until) {
        setUntil(0);
        clearInterval(id);
      } else tick((x) => x + 1);
    }, 500);
    return () => clearInterval(id);
  }, [until]);
  const left = until ? Math.max(0, Math.ceil((until - Date.now()) / 1000)) : 0;
  return { left, start: () => setUntil(Date.now() + seconds * 1000) };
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
  /** Background polling interval while the page is visible (only if autoRefresh). */
  intervalSec?: number;
  /** Poll in the background (default true). Owner overview sets false. */
  autoRefresh?: boolean;
  /** Minimum seconds between two network fetches (manual refresh button cooldown). */
  cooldownSec?: number;
  /**
   * Persist the last-fetch time with the snapshot: a reload / revisit inside the
   * cooldown shows the cached data and makes NO request.
   */
  persistCooldown?: boolean;
  /**
   * Manual-only: never fetch by itself (no polling, no fetch on return, no fetch when the
   * cooldown ends). Cached data is shown; the network is hit only on first visit without
   * cache, on the user's refresh click (after the cooldown) or after the user's own edits.
   */
  manualOnly?: boolean;
  /** When the user comes back to the tab/app after the cooldown, fetch immediately. */
  refreshOnReturn?: boolean;
  /**
   * Scheduled automatic refresh, also for manual-only screens: every `everySec` (counted from
   * the last fetch, so it also catches up when the app comes back from the background),
   * at most `maxCycles` times per visit (0 = unlimited). Afterwards: manual refresh only.
   */
  autoCycle?: { everySec: number; maxCycles: number };
}

const FETCHED_PREFIX = 'alami-fetched:';
const readFetchedAt = (key?: string) => {
  if (!key) return 0;
  try {
    return Number(localStorage.getItem(FETCHED_PREFIX + key)) || 0;
  } catch {
    return 0;
  }
};
/**
 * Store data another request already returned as a screen's fresh cached copy, so that
 * screen opens instantly without fetching it again (e.g. the ticket returned with a booking).
 */
export function primeSnapshot<T>(key: string, data: T) {
  saveSnapshot(key, data);
  writeFetchedAt(key, Date.now());
}

const writeFetchedAt = (key: string | undefined, at: number) => {
  if (!key) return;
  try {
    localStorage.setItem(FETCHED_PREFIX + key, String(at));
  } catch {
    /* ignore */
  }
};

/**
 * Fetch JSON with: cached-first rendering, persisted cooldown, optional background
 * refresh, fetch-on-return, offline detection and outbox flush when back online.
 *
 * Returns `fetchedAt` (last successful network fetch) and `freshAt` (set when a
 * user-visible fetch – first load, return, manual refresh – brought new data) so
 * screens can show "fresh data fetched" feedback.
 */
export function useLiveData<T>(url: string | null, opts: LiveOpts = {}) {
  const {
    snapshotKey,
    intervalSec = alamiConfig.timing.autoRefreshSeconds,
    autoRefresh = true,
    cooldownSec = alamiConfig.timing.refreshCooldownSeconds,
    persistCooldown: persistOpt = false,
    refreshOnReturn: refreshOnReturnOpt = false,
    manualOnly = false,
    autoCycle,
  } = opts;
  const persistCooldown = persistOpt || manualOnly;
  const refreshOnReturn = refreshOnReturnOpt && !manualOnly;
  const pollEnabled = autoRefresh && !manualOnly;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const [fromCache, setFromCache] = useState<number | null>(null);
  const [fetchFailed, setFetchFailed] = useState(false);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [freshAt, setFreshAt] = useState(0);
  const [, tick] = useState(0);
  const online = useOnline();
  const urlRef = useRef(url);
  urlRef.current = url;
  const fetchedRef = useRef(0);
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
        if (snapshotKey) {
          saveSnapshot(snapshotKey, d);
          if (persistCooldown) writeFetchedAt(snapshotKey, now);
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
    [snapshotKey, persistCooldown],
  );

  loadRef.current = load;
  const reload = useCallback(() => load(false), [load]);

  const elapsedSec = () => (Date.now() - fetchedRef.current) / 1000;

  // First render: cached snapshot instantly; network only if the cooldown is over.
  useEffect(() => {
    let cachedAt = 0;
    // new view (url changed): start clean – no error / offline state carried over from the previous one
    setError(null);
    setFetchFailed(false);
    setFromCache(null);
    if (snapshotKey) {
      const snap = loadSnapshot<T>(snapshotKey);
      if (snap) {
        setData(snap.data);
        cachedAt = persistCooldown ? readFetchedAt(snapshotKey) : 0;
      } else setData(null);
    }
    fetchedRef.current = cachedAt;
    setFetchedAt(cachedAt);
    // a copy saved on an earlier day (the day changes at 00:00) is never shown as today's state
    const sameDay = cachedAt && businessDate(new Date(cachedAt)) === businessDate();
    if (cachedAt && sameDay && (manualOnly || (Date.now() - cachedAt) / 1000 < cooldownSec)) {
      // cached data shown as-is: inside the lock window, or manual-only mode (user taps refresh)
      setLoading(false);
      return;
    }
    setLoading(true);
    load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, snapshotKey]);

  // Optional background polling (respects the cooldown).
  useEffect(() => {
    if (!pollEnabled) return;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine && elapsedSec() >= cooldownSec) load(false);
    }, intervalSec * 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, intervalSec, pollEnabled, cooldownSec]);

  // Scheduled auto refresh (customer: 5 min × 3, barber: 3 h unlimited).
  const cycles = useRef(0);
  useEffect(() => {
    cycles.current = 0;
  }, [url]);
  const cycleEvery = autoCycle?.everySec ?? 0;
  const cycleMax = autoCycle?.maxCycles ?? 0;
  useEffect(() => {
    if (!cycleEvery) return;
    const due = () => {
      if (cycleMax && cycles.current >= cycleMax) return;
      if (!navigator.onLine || elapsedSec() < cycleEvery) return;
      cycles.current += 1;
      load(document.visibilityState === 'visible');
    };
    const id = setInterval(due, 15_000);
    document.addEventListener('visibilitychange', due);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', due);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, cycleEvery, cycleMax]);
  const autoLeft = cycleEvery && cycleMax ? Math.max(0, cycleMax - cycles.current) : null;

  // Coming back to the page/app after the cooldown → fetch right away (with notice).
  useEffect(() => {
    if (!refreshOnReturn) return;
    const back = () => {
      if (document.visibilityState === 'visible' && navigator.onLine && elapsedSec() >= cooldownSec) load(true);
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('pageshow', back);
    window.addEventListener('focus', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('pageshow', back);
      window.removeEventListener('focus', back);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, refreshOnReturn, cooldownSec]);

  // Only on an offline → online transition: replay queued actions, then refresh.
  const wasOnline = useRef(true);
  useEffect(() => {
    if (online && !wasOnline.current) {
      // replay actions made offline; refetch only if something was actually sent (manual-only stays manual)
      flushOutbox().then((sent) => {
        if (sent > 0 || !manualOnly) load(false);
      });
    }
    wasOnline.current = online;
  }, [online, load]);

  // Countdown ticker for the refresh button.
  const cooldownLeft = fetchedAt ? Math.max(0, Math.ceil(cooldownSec - (Date.now() - fetchedAt) / 1000)) : 0;
  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const id = setTimeout(() => tick((x) => x + 1), 1000);
    return () => clearTimeout(id);
  }, [cooldownLeft, fetchedAt]);

  /** Manual refresh: blocked until the cooldown is over. */
  const refresh = useCallback((): Promise<void> => {
    if (elapsedSec() < cooldownSec) return Promise.resolve();
    setLoading(true);
    return load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, cooldownSec]);

  return {
    data,
    setData,
    error,
    loading,
    offline: !online || fetchFailed,
    fromCache,
    refresh,
    /** Forced fetch after the user changed something (bypasses the cooldown). */
    reload,
    cooldownLeft,
    fetchedAt,
    freshAt,
    /** automatic refreshes left this visit (null = unlimited / none) */
    autoLeft,
  };
}
