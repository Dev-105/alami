import { db, must } from './supabase';

export interface CatalogServiceIn {
  name_darja: string;
  name_ar?: string;
  emoji?: string | null;
  duration_minutes: number;
  price: number;
  sort_order?: number;
}
export interface CatalogOfferIn {
  title_darja: string;
  title_ar?: string;
  description_darja?: string | null;
  description_ar?: string | null;
  days_of_week?: number[] | null;
  start_time?: string | null;
  end_time?: string | null;
  price: number;
  duration_minutes: number;
  /** included services by Darja name (resolved in the target salon) */
  include_names?: string[];
}

const norm = (s: string) => s.trim().replace(/\s+/g, ' ');
const TIME_RE = /^\d{2}:\d{2}(:\d{2})?$/;

/**
 * Add services + offers to a salon (presets or a copy from another salon).
 * Items whose name already exists in the salon are skipped (no duplicates) and existing
 * services are reused when an offer includes them. Returns how many rows were added.
 */
export async function addCatalog(branchId: string, servicesIn: CatalogServiceIn[], offersIn: CatalogOfferIn[]) {
  const existing = must(await db().from('service_bubbles').select('id,name_darja,sort_order,is_active').eq('branch_id', branchId)) as {
    id: string;
    name_darja: string;
    sort_order: number;
    is_active: boolean;
  }[];
  const byName = new Map(existing.map((s) => [norm(s.name_darja), s.id]));
  let order = existing.reduce((m, s) => Math.max(m, s.sort_order ?? 0), 0);

  const newServices = servicesIn
    .filter((s) => s.name_darja && !byName.has(norm(s.name_darja)))
    .slice(0, 100)
    .map((s) => ({
      branch_id: branchId,
      name_darja: norm(s.name_darja).slice(0, 60),
      name_ar: norm(s.name_ar || s.name_darja).slice(0, 60),
      emoji: (s.emoji || 'scissors').slice(0, 30),
      duration_minutes: Math.min(240, Math.max(1, Math.round(Number(s.duration_minutes) || 30))),
      price: Math.max(0, Number(s.price) || 0),
      sort_order: ++order,
      is_active: true,
    }));
  if (newServices.length) {
    const rows = must(await db().from('service_bubbles').insert(newServices).select('id,name_darja')) as { id: string; name_darja: string }[];
    rows.forEach((r) => byName.set(norm(r.name_darja), r.id));
  }

  const offerNames = new Set(
    (must(await db().from('special_offers').select('title_darja').eq('branch_id', branchId)) as { title_darja: string }[]).map((o) => norm(o.title_darja)),
  );
  const newOffers = offersIn
    .filter((o) => o.title_darja && !offerNames.has(norm(o.title_darja)))
    .slice(0, 50)
    .map((o) => ({
      branch_id: branchId,
      title_darja: norm(o.title_darja).slice(0, 80),
      title_ar: norm(o.title_ar || o.title_darja).slice(0, 80),
      description_darja: o.description_darja?.slice(0, 300) || null,
      description_ar: o.description_ar?.slice(0, 300) || null,
      days_of_week: Array.isArray(o.days_of_week) && o.days_of_week.length ? o.days_of_week.map(Number).filter((d) => d >= 0 && d <= 6) : null,
      start_time: o.start_time && TIME_RE.test(o.start_time) ? o.start_time : null,
      end_time: o.end_time && TIME_RE.test(o.end_time) ? o.end_time : null,
      price: Math.max(0, Number(o.price) || 0),
      duration_minutes: Math.max(1, Math.round(Number(o.duration_minutes) || 45)),
      included_service_ids: (o.include_names ?? []).map((n) => byName.get(norm(n))).filter(Boolean) as string[],
      is_active: true,
      show_to_clients: true,
    }));
  if (newOffers.length) must(await db().from('special_offers').insert(newOffers).select('id'));
  return { services: newServices.length, offers: newOffers.length };
}
