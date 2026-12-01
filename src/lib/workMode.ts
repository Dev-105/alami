'use client';
import { apiPost } from './api';
import { removeSnapshot } from './offline';

/**
 * Owner work mode: the owner also works on a chair. The chosen barber profile is
 * remembered on this device, so the header button opens that work view directly.
 */
export const OWNER_BARBER_KEY = 'alami-owner-barber';

export function rememberedBarber(): string | null {
  try {
    return localStorage.getItem(OWNER_BARBER_KEY);
  } catch {
    return null;
  }
}

export function forgetBarber() {
  try {
    localStorage.removeItem(OWNER_BARBER_KEY);
  } catch {}
}

/** Switch the owner session to "working as <barber>"; caller then navigates to /barber. */
export async function enterWorkMode(barberId: string) {
  await apiPost('/api/admin/work-mode', { barberId });
  try {
    localStorage.setItem(OWNER_BARBER_KEY, barberId);
  } catch {}
  removeSnapshot('barber-me'); // never flash another barber's cached screen
}

/** Back to the plain owner session; caller then navigates to /admin. */
export async function exitWorkMode() {
  await apiPost('/api/admin/work-mode', { barberId: null });
  removeSnapshot('barber-me');
}
