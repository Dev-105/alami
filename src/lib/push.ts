'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Lang } from '@/config/alami.config';
import { apiPost } from './api';
import { deviceId } from './myTickets';

/**
 * Web Push on the client: permission, PushManager subscription and server sync.
 * Everything fails soft – a refused permission or an unsupported browser never breaks the UI.
 */

export type PushRole = { role: 'barber' | 'owner' } | { role: 'customer'; ticketCode: string };
export type PushStatus = 'unsupported' | 'ios-install' | 'default' | 'granted' | 'denied';

const PREF = 'alami-push-pref'; // 'on' | 'off'
const SYNC = 'alami-push-sync'; // last synced endpoint|role|ticket|lang
const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '';

function b64ToU8(base64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function pushStatus(): PushStatus {
  if (typeof window === 'undefined') return 'unsupported';
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    // iPhone: Web Push works only once the app is added to the Home Screen
    return isIos && !standalone ? 'ios-install' : 'unsupported';
  }
  if (!PUBLIC_KEY) return 'unsupported';
  return Notification.permission as PushStatus;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) {
    existing.update().catch(() => {}); // make sure the latest sw.js (push handlers) is running
    if (existing.active) return existing;
  } else {
    // ?v=<build id>: a new deploy = a new worker that clears the old caches
    const url = process.env.NODE_ENV === 'production' ? `/sw.js?v=${process.env.NEXT_PUBLIC_BUILD_ID || 'v4'}` : '/sw.js?mode=dev';
    await navigator.serviceWorker.register(url, { scope: '/' });
  }
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, rej) => setTimeout(() => rej(new Error('SW_TIMEOUT')), 10_000)),
  ]);
}

const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array) => {
  if (!a) return true; // browser does not expose it → assume ok
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
};

/**
 * Current, valid subscription for this browser. Heals the silent failure cases:
 *  - subscription created with an older VAPID key (pushes undecryptable) → re-subscribe
 *  - no subscription yet → subscribe
 */
async function freshSubscription(reg: ServiceWorkerRegistration): Promise<PushSubscription> {
  const key = b64ToU8(PUBLIC_KEY);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub.options?.applicationServerKey, key)) {
    await sub.unsubscribe().catch(() => {});
    sub = null;
  }
  return sub ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
}

const roleKey = (r: PushRole) => (r.role === 'customer' ? `customer:${r.ticketCode}` : r.role);
const ERR = (role: string) => `alami-push-error:${role}`;

/**
 * Upsert this browser for the role on the server.
 * Re-sent once per tab session (not "once forever"): if the server row was removed or replaced
 * meanwhile (another tab, cleanup, turned off elsewhere) it is restored automatically.
 */
async function sendToServer(sub: PushSubscription, r: PushRole, lang: Lang, force = false) {
  const key = `${sub.endpoint}|${roleKey(r)}|${lang}`;
  const slot = `${SYNC}:${r.role}`;
  if (!force && sessionStorage.getItem(slot) === key) return;
  try {
    await apiPost('/api/push/subscribe', {
      subscription: sub.toJSON(),
      role: r.role,
      ticketCode: r.role === 'customer' ? r.ticketCode : undefined,
      lang,
      deviceId: deviceId(),
    });
    sessionStorage.setItem(slot, key);
    localStorage.removeItem(ERR(r.role));
  } catch (e) {
    // keep the reason for the diagnostic panel (e.g. UNAUTHORIZED = this browser is logged in as another role)
    localStorage.setItem(ERR(r.role), (e as { code?: string })?.code || (e as Error)?.message || 'ERROR');
    throw e;
  }
}

export function lastPushError(role: PushRole['role']): string | null {
  return localStorage.getItem(ERR(role));
}

/** Ask permission (must run from a click) and subscribe this device. */
export async function enablePush(r: PushRole, lang: Lang): Promise<PushStatus> {
  const st = pushStatus();
  if (st === 'unsupported' || st === 'ios-install') return st;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm as PushStatus;
  const reg = await registration();
  const sub = await freshSubscription(reg);
  await sendToServer(sub, r, lang, true);
  localStorage.setItem(PREF, 'on');
  return 'granted';
}

/** Turn alerts off on this device (server rows removed + browser subscription dropped). */
export async function disablePush() {
  localStorage.setItem(PREF, 'off');
  for (const store of [localStorage, sessionStorage]) {
    Object.keys(store)
      .filter((k) => k.startsWith(SYNC))
      .forEach((k) => store.removeItem(k));
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await fetch('/api/push/subscribe', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    }
  } catch {
    /* ignore */
  }
}

/** Already allowed earlier → make sure this browser is linked to the current role/ticket. */
export async function syncPush(r: PushRole, lang: Lang, force = false) {
  if (pushStatus() !== 'granted' || localStorage.getItem(PREF) === 'off') return;
  try {
    const reg = await registration();
    const sub = await freshSubscription(reg);
    await sendToServer(sub, r, lang, force);
    localStorage.setItem(PREF, 'on');
  } catch {
    /* reason stored for diagnostics; retried on next page open */
  }
}

export interface DiagStep {
  id: 'support' | 'permission' | 'worker' | 'subscription' | 'server' | 'local' | 'push';
  ok: boolean;
  detail: string;
}

/**
 * End-to-end check for THIS browser and role, step by step, so a missing alert can be pinned to:
 * browser support, permission, service worker, subscription, server registration,
 * OS display (local notification) or the push service.
 */
export async function diagnosePush(r: PushRole, lang: Lang): Promise<DiagStep[]> {
  const steps: DiagStep[] = [];
  const st = pushStatus();
  steps.push({ id: 'support', ok: st !== 'unsupported' && st !== 'ios-install', detail: st });
  if (st === 'unsupported' || st === 'ios-install') return steps;
  steps.push({ id: 'permission', ok: st === 'granted', detail: Notification.permission });
  if (st !== 'granted') return steps;

  let reg: ServiceWorkerRegistration;
  try {
    reg = await registration();
    const url = reg.active?.scriptURL ?? '';
    steps.push({ id: 'worker', ok: !!reg.active, detail: url ? new URL(url).pathname + new URL(url).search : 'none' });
  } catch (e) {
    steps.push({ id: 'worker', ok: false, detail: (e as Error).message });
    return steps;
  }

  let sub: PushSubscription;
  try {
    sub = await freshSubscription(reg);
    steps.push({ id: 'subscription', ok: true, detail: new URL(sub.endpoint).host });
  } catch (e) {
    steps.push({ id: 'subscription', ok: false, detail: (e as Error).message });
    return steps;
  }

  try {
    await sendToServer(sub, r, lang, true); // (re)register now
    const res = await fetch(`/api/push/status?endpoint=${encodeURIComponent(sub.endpoint)}`, { cache: 'no-store' });
    const j = (await res.json()) as { roles?: string[] };
    steps.push({ id: 'server', ok: !!j.roles?.includes(r.role), detail: (j.roles ?? []).join(', ') || '-' });
  } catch {
    steps.push({ id: 'server', ok: false, detail: lastPushError(r.role) || 'ERROR' });
    return steps;
  }

  try {
    // shown by the browser directly (no network): if THIS does not appear, Windows / phone settings hide it
    await reg.showNotification('Alami · النوبة', { body: lang === 'ar' ? 'اختبار محلي ✓' : 'تجربة محلية ✓', tag: 'alami-local-test', icon: '/icons/icon-192.png' });
    steps.push({ id: 'local', ok: true, detail: 'shown' });
  } catch (e) {
    steps.push({ id: 'local', ok: false, detail: (e as Error).message });
  }

  try {
    const res = await fetch('/api/push/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint, lang }) });
    const j = (await res.json()) as { configured?: boolean; results?: { ok: boolean; status?: number; error?: string }[] };
    const tr = j.results?.[0];
    steps.push({
      id: 'push',
      ok: !!j.configured && !!tr?.ok,
      detail: !j.configured ? 'SERVER_KEYS_MISSING' : tr ? (tr.ok ? `HTTP ${tr.status}` : `${tr.status ?? ''} ${tr.error ?? ''}`.trim()) : 'NOT_REGISTERED',
    });
  } catch {
    steps.push({ id: 'push', ok: false, detail: 'OFFLINE' });
  }
  return steps;
}

export function isPushOn(): boolean {
  return pushStatus() === 'granted' && localStorage.getItem(PREF) !== 'off';
}

/** React state for notification controls (status, on/off, busy lock, enable/disable). */
export function usePush(r: PushRole | null, lang: Lang) {
  const [status, setStatus] = useState<PushStatus>('unsupported');
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const key = r ? roleKey(r) : '';

  useEffect(() => {
    setStatus(pushStatus());
    setOn(isPushOn());
    if (!r) return;
    syncPush(r, lang).then(() => setOn(isPushOn()));
    const onMsg = (e: MessageEvent) => e.data?.type === 'alami-push-resync' && syncPush(r, lang, true);
    navigator.serviceWorker?.addEventListener('message', onMsg);
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, lang]);

  const run = useCallback(async (fn: () => Promise<unknown>) => {
    if (lock.current) return; // no double subscribe / unsubscribe
    lock.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      setStatus(pushStatus());
      setOn(isPushOn());
      lock.current = false;
      setBusy(false);
    }
  }, []);

  const enable = useCallback(() => (r ? run(() => enablePush(r, lang)) : Promise.resolve()), [r, lang, run]);
  const disable = useCallback(() => run(disablePush), [run]);
  return { status, on, busy, enable, disable };
}
