'use client';
import { alamiConfig } from '@/config/alami.config';

export interface MyTicket {
  code: string;
  slug: string;
  savedAt: number;
  /** true while waiting / called / in service → the device is locked on the ticket screen */
  active?: boolean;
}

const KEY = alamiConfig.storageKeys.myTickets;
const DEVICE_KEY = 'alami-device-id';

export function getMyTickets(): MyTicket[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]') as MyTicket[];
    // Only what matters: the active ticket (until released) and tickets saved today.
    const today = new Date().toDateString();
    return list.filter((t) => t.active || new Date(t.savedAt).toDateString() === today);
  } catch {
    return [];
  }
}

function save(list: MyTicket[]) {
  localStorage.setItem(KEY, JSON.stringify(list.slice(0, 10)));
}

export function addMyTicket(t: Omit<MyTicket, 'savedAt'>) {
  const list = getMyTickets().filter((x) => x.code !== t.code);
  list.unshift({ ...t, savedAt: Date.now() });
  save(list);
}

export function removeMyTicket(code: string) {
  save(getMyTickets().filter((x) => x.code !== code));
}

export function setTicketActive(code: string, active: boolean) {
  save(getMyTickets().map((x) => (x.code === code ? { ...x, active } : x)));
}

/** What the customer is shown: the active ticket only (empty when none). */
export function getVisibleTickets(): MyTicket[] {
  const a = getActiveTicket();
  return a ? [a] : [];
}

/** The ticket this device is locked on (if any). */
export function getActiveTicket(): MyTicket | undefined {
  return getMyTickets().find((t) => t.active);
}

/** Stable anonymous id for this browser – the server allows one active ticket per device. */
export function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}
