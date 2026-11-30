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
  if (existing) return existing;
  const url = process.env.NODE_ENV === 'production' ? '/sw.js' : '/sw.js?mode=dev';
  await navigator.serviceWorker.register(url, { scope: '/' });
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, rej) => setTimeout(() => rej(new Error('SW_TIMEOUT')), 10_000)),
  ]);
}

const roleKey = (r: PushRole) => (r.role === 'customer' ? `customer:${r.ticketCode}` : r.role);

async function sendToServer(sub: PushSubscription, r: PushRole, lang: Lang, force = false) {
  const key = `${sub.endpoint}|${roleKey(r)}|${lang}`;
  const slot = `${SYNC}:${r.role}`; // one sync slot per role → customer/barber/owner tabs never overwrite each other
  if (!force && localStorage.getItem(slot) === key) return;
  await apiPost('/api/push/subscribe', {
    subscription: sub.toJSON(),
    role: r.role,
    ticketCode: r.role === 'customer' ? r.ticketCode : undefined,
    lang,
    deviceId: deviceId(),
  });
  localStorage.setItem(slot, key);
}

/** Ask permission (must run from a click) and subscribe this device. */
export async function enablePush(r: PushRole, lang: Lang): Promise<PushStatus> {
  const st = pushStatus();
  if (st === 'unsupported' || st === 'ios-install') return st;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm as PushStatus;
  const reg = await registration();
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(PUBLIC_KEY) }));
  await sendToServer(sub, r, lang, true);
  localStorage.setItem(PREF, 'on');
  return 'granted';
}

/** Turn alerts off on this device (server row removed + browser subscription dropped). */
export async function disablePush() {
  localStorage.setItem(PREF, 'off');
  Object.keys(localStorage)
    .filter((k) => k.startsWith(SYNC))
    .forEach((k) => localStorage.removeItem(k));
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

/** Already allowed earlier → silently make sure this device is linked to the current role/ticket. */
export async function syncPush(r: PushRole, lang: Lang, force = false) {
  if (pushStatus() !== 'granted' || localStorage.getItem(PREF) === 'off') return;
  try {
    const reg = await registration();
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(PUBLIC_KEY) }));
    await sendToServer(sub, r, lang, force);
    localStorage.setItem(PREF, 'on');
  } catch {
    /* offline / push service down – try again next visit */
  }
}

/** Diagnostics: send a test alert to this browser and return the push-service answer. */
export async function testPush(lang: Lang): Promise<{ ok: boolean; detail: string }> {
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return { ok: false, detail: 'NO_SUBSCRIPTION' };
    const res = await fetch('/api/push/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint, lang }) });
    const j = (await res.json()) as { configured?: boolean; results?: { ok: boolean; status?: number; error?: string }[] };
    if (!j.configured) return { ok: false, detail: 'SERVER_KEYS_MISSING' };
    const r = j.results?.[0];
    if (!r) return { ok: false, detail: 'NOT_REGISTERED' };
    return { ok: r.ok, detail: r.ok ? `push service ${r.status}` : `${r.status ?? ''} ${r.error ?? ''}`.trim() };
  } catch {
    return { ok: false, detail: 'OFFLINE' };
  }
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
