'use client';
import { useEffect } from 'react';

/**
 * Transaction sound effects (Web Audio).
 *  - 'cash'     → money added / credited  (public/sounds/cash.mp3)
 *  - 'discount' → money deducted / discount (public/sounds/discount.wav, generated)
 *
 * Role-scoped: only the Barber and Owner screens call enableSounds(), which preloads AND
 * caches both files (Cache Storage) on first entry. Customer screens never enable it, so
 * nothing is downloaded or cached for customers and no sound ever plays there.
 *
 * Autoplay-safe: the AudioContext is unlocked on the first tap/key; until then (or if the
 * browser blocks audio) play() silently does nothing – it never throws into the UI.
 */

export type Sound = 'cash' | 'discount';
const SRC: Record<Sound, string> = { cash: '/sounds/cash.mp3', discount: '/sounds/discount.wav' };
const CACHE = 'alami-sounds-v1';

let enabled = false;
let ctx: AudioContext | null = null;
const buffers: Partial<Record<Sound, AudioBuffer>> = {};
let loading: Promise<void> | null = null;
let unlockInstalled = false;

function audioCtx(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  return ctx;
}

async function fetchCached(url: string): Promise<ArrayBuffer> {
  try {
    if ('caches' in window) {
      const cache = await caches.open(CACHE);
      let res = await cache.match(url);
      if (!res) {
        res = await fetch(url);
        if (res.ok) await cache.put(url, res.clone());
      }
      return await res.arrayBuffer();
    }
  } catch {
    /* Cache Storage unavailable (private mode…) → plain fetch */
  }
  return (await fetch(url)).arrayBuffer();
}

function preload(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    const c = audioCtx();
    if (!c) return;
    await Promise.all(
      (Object.keys(SRC) as Sound[]).map(async (s) => {
        if (buffers[s]) return;
        try {
          buffers[s] = await c.decodeAudioData(await fetchCached(SRC[s]));
        } catch {
          /* missing / undecodable file → that sound simply stays silent */
        }
      }),
    );
  })();
  return loading;
}

function installUnlock() {
  if (unlockInstalled) return;
  unlockInstalled = true;
  const unlock = () => {
    const c = audioCtx();
    if (c && c.state === 'suspended') c.resume().catch(() => {});
    if (c?.state === 'running') {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('touchend', unlock);
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);
  window.addEventListener('touchend', unlock, { passive: true });
}

/** Barber / Owner only: preload + cache the sounds and arm the autoplay unlock. */
export function enableSounds() {
  if (typeof window === 'undefined') return;
  enabled = true;
  installUnlock();
  void preload();
}

/** Play a cue (no-op for customers, when audio is still locked, or on any error). */
export async function playSound(s: Sound) {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const c = audioCtx();
    if (!c) return;
    if (c.state === 'suspended') await c.resume().catch(() => {});
    if (c.state !== 'running') return; // autoplay still blocked: stay silent
    if (!buffers[s]) await preload();
    const buf = buffers[s];
    if (!buf) return;
    const src = c.createBufferSource();
    src.buffer = buf;
    const gain = c.createGain();
    gain.gain.value = s === 'cash' ? 0.9 : 0.7;
    src.connect(gain).connect(c.destination);
    src.start();
  } catch {
    /* never break the UI for a sound */
  }
}

/** Hook for staff screens: enables (preloads + caches) sounds on first entry. */
export function useStaffSounds() {
  useEffect(() => {
    enableSounds();
  }, []);
}

/** Classify a ledger / wallet movement: credit → cash sound, debit → discount sound. */
export function soundForMovement(type: string, amount: number): Sound | null {
  if (type === 'rollover_save') return null; // moving to savings is neither earning nor loss
  if (type === 'deduction') return 'discount';
  if (type === 'full_payout' || type === 'partial_payout' || type === 'owner_handover') return 'cash'; // owner hands money to the barber
  if (type === 'price_edit') return amount < 0 ? 'discount' : 'cash';
  return amount < 0 ? 'discount' : amount > 0 ? 'cash' : null;
}
