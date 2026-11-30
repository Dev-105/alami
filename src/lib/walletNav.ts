'use client';

/**
 * Owner dashboard ⇄ barber wallet navigation.
 * Opening a wallet remembers the exact dashboard screen (tab hash + scroll); leaving the
 * wallet goes back to it (history back when possible, otherwise a replace – never a push,
 * so no back/forward loops). Switching between barbers' wallets uses replace as well.
 */
const RETURN_KEY = 'alami-wallet-return';
const RESTORE_KEY = 'alami-restore-scroll';

interface ReturnPoint {
  url: string;
  y: number;
}

const here = () => location.pathname + location.search + location.hash;

/** Call right before opening a barber wallet from the dashboard. */
export function rememberReturn() {
  try {
    const point = JSON.stringify({ url: here(), y: Math.round(window.scrollY) });
    sessionStorage.setItem(RETURN_KEY, point);
    sessionStorage.setItem(RESTORE_KEY, point); // also covers the browser/phone back button
  } catch {
    /* ignore */
  }
}

export function readReturn(): ReturnPoint | null {
  try {
    return JSON.parse(sessionStorage.getItem(RETURN_KEY) || 'null');
  } catch {
    return null;
  }
}

/**
 * Leave the wallet: back to the remembered screen, else to the barbers tab.
 * `back` / `replace` come from the Next router (client navigation, no full reload).
 */
export function leaveWallet(router: { back: () => void; replace: (u: string) => void }) {
  const ret = readReturn();
  try {
    sessionStorage.removeItem(RETURN_KEY);
    if (ret) sessionStorage.setItem(RESTORE_KEY, JSON.stringify(ret));
  } catch {
    /* ignore */
  }
  if (ret && window.history.length > 1) router.back(); // the entry right before is that dashboard screen
  else router.replace(ret?.url || '/admin#barbers');
}

/** On the dashboard: restore the scroll position saved when the wallet was opened. */
export function restoreScroll() {
  try {
    const ret = JSON.parse(sessionStorage.getItem(RESTORE_KEY) || 'null') as ReturnPoint | null;
    if (!ret) return;
    sessionStorage.removeItem(RESTORE_KEY);
    if (ret.url.split('#')[1] !== location.hash.slice(1) && ret.url !== here()) return;
    // after the cached data has painted
    requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo({ top: ret.y })));
  } catch {
    /* ignore */
  }
}
