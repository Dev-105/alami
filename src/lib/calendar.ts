'use client';

/**
 * "أضف في التقويم": hand the appointment to the customer's own calendar app – no login.
 *  - iPhone / iPad → an .ics event (with a 30-min VALARM reminder) served by
 *    /api/public/calendar, which iOS opens straight in Apple Calendar ("Add").
 *  - Android / others → a pre-filled Google Calendar event (user just taps Save).
 */
export interface CalEvent {
  uid: string;
  title: string;
  start: number; // epoch ms
  end: number; // epoch ms
  details: string;
  location?: string;
  url?: string;
  alarmMinutes?: number;
}

export function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** 20261201T093000Z */
export function utcStamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export function googleCalendarUrl(e: CalEvent): string {
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: e.title,
    dates: `${utcStamp(e.start)}/${utcStamp(e.end)}`,
    details: e.url ? `${e.details}\n\n${e.url}` : e.details,
  });
  if (e.location) p.set('location', e.location);
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

export function icsUrl(e: CalEvent): string {
  const p = new URLSearchParams({
    uid: e.uid,
    title: e.title,
    start: String(e.start),
    end: String(e.end),
    details: e.details,
    alarm: String(e.alarmMinutes ?? 30),
  });
  if (e.location) p.set('location', e.location);
  if (e.url) p.set('url', e.url);
  return `/api/public/calendar?${p.toString()}`;
}

/**
 * Open the right calendar flow for this device in a NEW tab (never hijacks the ticket page).
 * iPhone → the .ics event (Apple Calendar "Add"), others → Google Calendar's pre-filled event.
 * `force` picks one explicitly. (With 'noopener' window.open returns null even on success,
 * so the result cannot tell whether a popup blocker stopped it – the prompt stays tappable.)
 */
export function addToCalendar(e: CalEvent, force?: 'ics' | 'google') {
  const mode = force ?? (isIOS() ? 'ics' : 'google');
  const url = mode === 'ics' ? new URL(icsUrl(e), window.location.origin).toString() : googleCalendarUrl(e);
  window.open(url, '_blank', 'noopener,noreferrer');
}
