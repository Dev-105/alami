/**
 * Alami (النوبة) – central business & UI configuration.
 * Tweak values here; every page, API route and helper reads from this file.
 */

export type Lang = 'darja' | 'ar';
export type Theme = 'dark' | 'light';

export const alamiConfig = {
  brand: {
    name: 'Alami',
    nameAr: 'النوبة',
    tagline: { darja: 'شد النوبة ديالك من التليفون', ar: 'احجز دورك من هاتفك' },
  },

  /** Shop local time zone – all "today", breaks and hours use it. */
  timeZone: 'Africa/Casablanca',
  /**
   * Fixed shop clock offset from UTC, identical on the server AND in every browser.
   * Time-zone databases disagree about Morocco (Node said GMT+1 while browsers / Windows
   * say GMT+0), which shifted opening hours by one hour. A fixed offset removes that.
   *   '+00:00' (default) · '+01:00' · 'auto' = use the time-zone database (timeZone above).
   * Override with NEXT_PUBLIC_ALAMI_UTC_OFFSET (e.g. during Ramadan / if Morocco changes).
   */
  utcOffset: process.env.NEXT_PUBLIC_ALAMI_UTC_OFFSET || '+00:00',
  /**
   * The shop's business day starts here, not at midnight: 00:01 after a 23:00 close still
   * belongs to the running day (late clients, after-hours requests, reports).
   * Keep it BEFORE the earliest opening time. Must match alami_today() in SQL (migration 009).
   */
  businessDayStartsAt: '00:00',
  currency: 'DH',

  ui: {
    defaultTheme: 'dark' as Theme,
    defaultLang: 'darja' as Lang,
    /** Tailwind classes for the main accent – change for a new look. */
    accent: {
      solid: 'bg-brand-500 text-zinc-950 hover:bg-brand-400',
      text: 'text-brand-600 dark:text-brand-400',
      ring: 'ring-brand-500',
      soft: 'bg-brand-500/10 text-brand-700 dark:text-brand-300',
    },
    themeColor: { dark: '#121110', light: '#faf9f6' },
  },

  storageKeys: {
    theme: 'alami-theme',
    lang: 'alami-lang',
    myTickets: 'alami-my-tickets',
    snapshotPrefix: 'alami-snap:',
    outbox: 'alami-outbox',
  },

  timing: {
    /** A service is an ESTIMATE in this range, never a hard cap. */
    serviceMinMinutes: 30,
    serviceMaxMinutes: 45,
    serviceDefaultMinutes: 35,
    /** The customer can file a complaint about the barber from X minutes before the turn. */
    complaintOpensBeforeMinutes: 10,
    /** The refresh button blinks when the data is older than X minutes (the automatic refresh could not run). */
    refreshBlinkAfterMinutes: 11,
    /** Called client gets this many minutes to show up before skip/removal. */
    graceMinutes: 10,
    /** Choices offered to the barber for the grace period. */
    graceOptions: [5, 10, 15, 20],
    /** Reuse numbers freed by cancelled / no-show tickets (smallest free number). */
    recycleQueueNumbers: true,
    /** One fetch when the app is opened, then one every X minutes while it is in front. */
    autoRefreshMinutes: 10,
    /** No new clients within this buffer before an "away until end of day" block (30–45). */
    awayBufferMinutes: 40,
    /** Barber gets a closing alert when the queue end is within X minutes of closing (or past it). */
    closingAlertMinutes: 20,
    /** If the current client overruns the estimate, assume this many more minutes. */
    overrunPadMinutes: 5,
    /** After closing time the barber may still call/start clients already in the queue for this long (no new walk-ins). */
    serveAfterCloseMinutes: 60,
  },

  /** Punctuality – only when the owner switches "تسيير الوقت" ON. Measured from the barber's own start time. */
  attendance: {
    lateAfterMinutes: 5,
    earlyFromMinutes: 5,
    /** late: random hold [min, max] DH, always given back the same day */
    lateHoldDh: [3, 4],
    /** early: random bonus [min, max] DH, kept */
    earlyBonusDh: [2, 3],
    refundAfterHours: 3,
    /** earliest check-in: X hours before the start time */
    checkInOpensHours: 3,
  },

  /** Forgotten "بدا" / "سالا" (minutes after the expected time). */
  autoFlow: {
    /** customer alert: "your turn is close" */
    approachingMinutes: 15,
    /** client in the chair past the expected end: alert, then completed by the app */
    finishAlertMinutes: 5,
    finishAfterMinutes: 25,
    /** first in line not started: alert, then (service time + X) taken out of the queue, no money */
    startAlertMinutes: 5,
    closeAfterMinutes: 30,
    graceAlertMinutes: 2,
  },

  /** Barber's bank (/bank): the daily counter restarts at this hour. */
  /** The day's total in the barber workspace starts again from 0 at this time (the bank keeps everything). */
  payout: { counterResetsAt: '08:00' },

  /** Customer coins (النقاط) – identified by phone number. */
  loyalty: {
    welcomeCoins: 50,
    /** Every completed visit: + these points (on top of service / game points). */
    visitCoins: 15,
    /** After a service: round(paid × coinsPerDh) (at least minServiceCoins) + random 0…randomBonusMax. */
    coinsPerDh: 0.2,
    minServiceCoins: 3,
    randomBonusMax: 5,
    /** Paid amount the customer confirms may differ from the recorded price by this much. */
    paidToleranceDh: 1,
  },

  booking: {
    /** Next-day bookings close after this local time the day before. */
    deadline: '23:00',
    /** Max bookings on the same slot for one barber. */
    maxPerSlot: 1,
  },

  /** Customer anti-abuse (per day). Over the limit → device AND its network blocked until tomorrow. */
  antiAbuse: {
    /** more than this many withdrawals (سحب النوبة) in a day → blocked */
    maxWithdrawalsPerDay: 3,
    /** more than this many actions (take + withdraw + switch) in a day → blocked */
    maxCombinedPerDay: 5,
    /** withdrawals + switches from one network by any devices (catches id resets) */
    maxNetworkCombinedPerDay: 12,
    /** also block the same Wi-Fi / public IP (careful: mobile carriers can share IPs) */
    blockNetwork: true,
  },

  /** Optional biometric / device-lock re-verification (OFF by default, user opt-in in Settings). */
  deviceLock: {
    idleHoursOptions: [1, 3, 4],
    defaultIdleHours: 3,
  },

  money: {
    /** Baksheesh recorded in the system goes to the barber's wallet. */
    baksheeshToWallet: true,
    commissionPresets: [50, 40, 30],
    defaultCommissionRate: 50,
  },

  expenses: {
    categories: ['supplies', 'drinks', 'cleaning', 'equipment', 'rent', 'water', 'electricity', 'internet', 'loyalty', 'other'] as const,
    /** categories counted as fixed bills in reports (rent, water, electricity…) */
    billCategories: ['rent', 'water', 'electricity', 'internet'] as const,
  },

  offline: {
    /** Snapshots older than this are still shown but flagged as stale. */
    staleAfterMinutes: 10,
  },
} as const;

export type AlamiConfig = typeof alamiConfig;
