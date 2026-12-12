'use client';
import { alamiConfig } from '@/config/alami.config';

/**
 * Optional device-lock re-verification (Fingerprint / Face ID / Windows Hello / device PIN)
 * through WebAuthn platform authenticators.
 *
 * - STRICTLY OPT-IN: nothing is stored until the user turns it on in Settings → OFF by default.
 * - Scopes: 'barber' (workspace + wallet), 'owner' (dashboard), 'customer' (only while a ticket is active).
 * - After `idleHours` without activity the screen locks until the device owner re-verifies.
 * - This is a local privacy lock (no biometric data ever leaves the device, nothing is sent to the server).
 * - Unsupported browser/device → the option can't be enabled; if verification becomes impossible later
 *   (credential removed, API missing) the lock is dropped instead of blocking access.
 */

export type LockScope = 'barber' | 'owner' | 'customer' | 'bank';

interface LockState {
  credId: string; // base64url
  idleHours: number;
  enabledAt: number;
}

const KEY = (s: LockScope) => `alami-lock:${s}`;
const ACTIVE = (s: LockScope) => `alami-last-active:${s}`;

const b64u = (buf: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const fromB64u = (s: string) => {
  const raw = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};
const random = (n: number) => crypto.getRandomValues(new Uint8Array(new ArrayBuffer(n)));

/** Can this browser/device do a platform user-verification (fingerprint, face, device PIN)? */
export async function lockSupported(): Promise<boolean> {
  try {
    if (typeof window === 'undefined' || !window.isSecureContext || !window.PublicKeyCredential) return false;
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export function getLock(scope: LockScope): LockState | null {
  try {
    return JSON.parse(localStorage.getItem(KEY(scope)) || 'null');
  } catch {
    return null;
  }
}

export function isLockOn(scope: LockScope) {
  return !!getLock(scope);
}

/** Turn ON: registers a device credential (the OS shows its fingerprint/face/PIN prompt). */
export async function enableLock(scope: LockScope, idleHours: number): Promise<'ok' | 'unsupported' | 'cancelled'> {
  if (!(await lockSupported())) return 'unsupported';
  try {
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge: random(32),
        rp: { name: `${alamiConfig.brand.name} · ${alamiConfig.brand.nameAr}`, id: location.hostname },
        user: { id: random(16), name: `alami-${scope}`, displayName: `Alami (${scope})` },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        timeout: 60_000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;
    if (!cred) return 'cancelled';
    localStorage.setItem(KEY(scope), JSON.stringify({ credId: b64u(cred.rawId), idleHours, enabledAt: Date.now() } satisfies LockState));
    touch(scope);
    return 'ok';
  } catch {
    return 'cancelled';
  }
}

export function disableLock(scope: LockScope) {
  localStorage.removeItem(KEY(scope));
  localStorage.removeItem(ACTIVE(scope));
}

export function setIdleHours(scope: LockScope, idleHours: number) {
  const s = getLock(scope);
  if (s) localStorage.setItem(KEY(scope), JSON.stringify({ ...s, idleHours }));
}

/** Record activity (throttled by the caller). */
export function touch(scope: LockScope) {
  try {
    localStorage.setItem(ACTIVE(scope), String(Date.now()));
  } catch {
    /* ignore */
  }
}

/** Should the screen be locked now? (enabled + idle longer than the chosen hours) */
export function shouldLock(scope: LockScope): boolean {
  const s = getLock(scope);
  if (!s) return false;
  const last = Number(localStorage.getItem(ACTIVE(scope))) || s.enabledAt;
  return Date.now() - last > s.idleHours * 3_600_000;
}

/**
 * Ask the device owner to re-verify.
 *  'ok'          → unlocked
 *  'cancelled'   → user dismissed / failed (stay locked, can retry)
 *  'unavailable' → this device can no longer verify (lock is dropped so access is never blocked)
 */
export async function verifyLock(scope: LockScope): Promise<'ok' | 'cancelled' | 'unavailable'> {
  const s = getLock(scope);
  if (!s) return 'ok';
  if (!(await lockSupported())) {
    disableLock(scope);
    return 'unavailable';
  }
  try {
    const res = await navigator.credentials.get({
      publicKey: {
        challenge: random(32),
        rpId: location.hostname,
        allowCredentials: [{ type: 'public-key', id: fromB64u(s.credId), transports: ['internal'] }],
        userVerification: 'required',
        timeout: 60_000,
      },
    });
    if (!res) return 'cancelled';
    touch(scope);
    return 'ok';
  } catch (e) {
    // InvalidStateError / NotSupportedError → credential gone or API unusable: never lock the user out
    const name = (e as DOMException)?.name;
    if (name === 'InvalidStateError' || name === 'NotSupportedError' || name === 'SecurityError') {
      disableLock(scope);
      return 'unavailable';
    }
    return 'cancelled';
  }
}
