import { getSetting } from './settings';

/** Owner's global switches (admin → salons → system). Stored in app_settings. */
export interface Features {
  /** points, store, games and every points indicator */
  points: boolean;
  /** punctuality: check-in, late hold (given back) / early bonus */
  attendance: boolean;
  /** forgotten Start / Finish: alerts, then the app closes the turn by itself */
  auto: boolean;
}

export async function getFeatures(): Promise<Features> {
  return {
    points: (await getSetting('points_enabled')) !== false, // ON unless switched off
    attendance: (await getSetting('attendance_enabled')) === true, // OFF unless switched on
    auto: (await getSetting('auto_progress')) !== false,
  };
}
