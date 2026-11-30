'use client';
import { flushSync } from 'react-dom';

/**
 * "Near-instant" UI updates: apply new data inside a short View Transition (~180 ms
 * cross-fade; elements with a view-transition-name glide to their new spot) so results
 * settle smoothly instead of popping. Same screen, same scroll, no navigation.
 * Falls back to an immediate update when unsupported, hidden, or reduced-motion.
 */
type VTDoc = Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };

let running = false;

export function smoothUpdate(update: () => void, animate = true) {
  if (typeof document === 'undefined') return update();
  const doc = document as VTDoc;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!animate || reduce || running || !doc.startViewTransition || document.visibilityState !== 'visible') {
    update();
    return;
  }
  try {
    running = true;
    const vt = doc.startViewTransition(() => flushSync(update));
    vt.finished.finally(() => {
      running = false;
    });
  } catch {
    running = false;
    update();
  }
}
