import { db } from './supabase';

/**
 * Owner switches (app_settings, migration 014), cached for 30 s per server instance so the
 * hot paths (salon page, booking) do not pay one extra query each time.
 */
let cache: { at: number; values: Record<string, unknown> } | null = null;
const TTL = 30_000;

export function clearSettingsCache() {
  cache = null;
}

export async function getSetting(key: string): Promise<unknown> {
  if (!cache || Date.now() - cache.at > TTL) {
    const r = await db().from('app_settings').select('key,value');
    const rows = (r.error ? [] : r.data ?? []) as { key: string; value: unknown }[];
    cache = { at: Date.now(), values: Object.fromEntries(rows.map((x) => [x.key, x.value])) };
  }
  return cache.values[key];
}
