/**
 * Standard modern-barbershop catalog ("العروض والخدمات") ready to use: the owner picks
 * what the salon does and only adjusts prices. `byDefault` items are added automatically
 * to every NEW salon. Prices are typical Moroccan prices (DH) – edit freely here.
 */
import type { IconName } from '@/components/Icon';

export type PresetCategory = 'hair' | 'beard' | 'care' | 'kids';

export interface ServicePreset {
  key: string;
  cat: PresetCategory;
  icon: IconName;
  name_darja: string;
  name_ar: string;
  duration: number; // minutes
  price: number; // DH
  byDefault?: boolean;
}

export interface OfferPreset {
  key: string;
  title_darja: string;
  title_ar: string;
  description_darja?: string;
  description_ar?: string;
  includes: string[]; // ServicePreset keys
  price: number;
  duration: number;
  days?: number[]; // 0 = Sunday … 6 = Saturday; empty = every day
  start?: string;
  end?: string;
  byDefault?: boolean;
}

export const PRESET_CATEGORIES: { id: PresetCategory; darja: string; ar: string; icon: IconName }[] = [
  { id: 'hair', darja: 'الشعر', ar: 'الشعر', icon: 'scissors' },
  { id: 'beard', darja: 'اللحية', ar: 'اللحية', icon: 'brush' },
  { id: 'care', darja: 'العناية و الصباغة', ar: 'العناية والصبغ', icon: 'magic' },
  { id: 'kids', darja: 'الدراري', ar: 'الأطفال', icon: 'kid' },
];

export const SERVICE_PRESETS: ServicePreset[] = [
  // hair
  { key: 'cut_classic', cat: 'hair', icon: 'scissors', name_darja: 'حسانة عادية', name_ar: 'قص الشعر الكلاسيكي', duration: 30, price: 40, byDefault: true },
  { key: 'cut_degrade', cat: 'hair', icon: 'scissors', name_darja: 'ديغرادي', name_ar: 'قصة متدرجة (ديغرادي)', duration: 40, price: 50, byDefault: true },
  { key: 'cut_fade', cat: 'hair', icon: 'scissors', name_darja: 'فاد (Fade)', name_ar: 'قصة فاد', duration: 45, price: 60, byDefault: true },
  { key: 'cut_scissors', cat: 'hair', icon: 'scissors', name_darja: 'حسانة بالمقص', name_ar: 'قص بالمقص', duration: 40, price: 50 },
  { key: 'cut_buzz', cat: 'hair', icon: 'scissors', name_darja: 'حسانة بالماكينة (زيرو)', name_ar: 'حلاقة بالماكينة', duration: 20, price: 30 },
  { key: 'hair_wash', cat: 'hair', icon: 'droplet', name_darja: 'غسيل الشعر', name_ar: 'غسل الشعر', duration: 10, price: 15, byDefault: true },
  { key: 'styling', cat: 'hair', icon: 'wind', name_darja: 'تسريحة (جيل / واكس)', name_ar: 'تصفيف الشعر', duration: 15, price: 20 },
  { key: 'brushing', cat: 'hair', icon: 'wind', name_darja: 'براشينغ / سيشوار', name_ar: 'تجفيف وتصفيف (براشينغ)', duration: 20, price: 30 },
  // beard
  { key: 'beard_trim', cat: 'beard', icon: 'brush', name_darja: 'تحسين اللحية', name_ar: 'تهذيب اللحية', duration: 15, price: 20, byDefault: true },
  { key: 'beard_shave', cat: 'beard', icon: 'brush', name_darja: 'حسانة اللحية بالموس', name_ar: 'حلاقة اللحية بالموس', duration: 20, price: 25, byDefault: true },
  { key: 'beard_contour', cat: 'beard', icon: 'brush', name_darja: 'تحديد اللحية (كونتور)', name_ar: 'تحديد اللحية', duration: 15, price: 20 },
  { key: 'beard_hot_towel', cat: 'beard', icon: 'brush', name_darja: 'فوطة سخونة + موس', name_ar: 'منشفة ساخنة وحلاقة تقليدية', duration: 25, price: 35 },
  // care & colour
  { key: 'face_mask', cat: 'care', icon: 'magic', name_darja: 'ماسك الوجه', name_ar: 'قناع الوجه', duration: 20, price: 30, byDefault: true },
  { key: 'black_mask', cat: 'care', icon: 'magic', name_darja: 'ماسك الرؤوس الكحلين', name_ar: 'قناع إزالة الرؤوس السوداء', duration: 20, price: 30 },
  { key: 'face_clean', cat: 'care', icon: 'stars', name_darja: 'تنقية البشرة', name_ar: 'تنظيف البشرة', duration: 30, price: 50 },
  { key: 'eyebrows', cat: 'care', icon: 'stars', name_darja: 'تحسين الحواجب', name_ar: 'تهذيب الحواجب', duration: 10, price: 15 },
  { key: 'wax', cat: 'care', icon: 'stars', name_darja: 'الشمع (النيف و الودنين)', name_ar: 'إزالة الشعر بالشمع (الأنف والأذنين)', duration: 10, price: 15 },
  { key: 'hair_color', cat: 'care', icon: 'droplet', name_darja: 'صباغة الشعر', name_ar: 'صبغ الشعر', duration: 45, price: 80 },
  { key: 'beard_color', cat: 'care', icon: 'droplet', name_darja: 'صباغة اللحية', name_ar: 'صبغ اللحية', duration: 20, price: 40 },
  { key: 'keratin', cat: 'care', icon: 'droplet', name_darja: 'كيراتين / بروتين', name_ar: 'علاج الكيراتين', duration: 60, price: 200 },
  // kids
  { key: 'kids_cut', cat: 'kids', icon: 'kid', name_darja: 'حسانة الدراري', name_ar: 'قص شعر الأطفال', duration: 25, price: 30, byDefault: true },
  { key: 'kids_degrade', cat: 'kids', icon: 'kid', name_darja: 'ديغرادي الدراري', name_ar: 'قصة متدرجة للأطفال', duration: 30, price: 35 },
];

export const OFFER_PRESETS: OfferPreset[] = [
  { key: 'pack_cut_beard', title_darja: 'حسانة + لحية', title_ar: 'قص الشعر + اللحية', includes: ['cut_classic', 'beard_trim'], price: 55, duration: 45, byDefault: true },
  {
    key: 'pack_full',
    title_darja: 'الباكاج الكامل',
    title_ar: 'الباقة الكاملة',
    description_darja: 'ديغرادي + لحية + ماسك + غسيل',
    description_ar: 'قصة متدرجة + لحية + قناع + غسل',
    includes: ['cut_degrade', 'beard_trim', 'face_mask', 'hair_wash'],
    price: 100,
    duration: 75,
    byDefault: true,
  },
  {
    key: 'pack_groom',
    title_darja: 'عرض العريس',
    title_ar: 'باقة العريس',
    description_darja: 'فاد + فوطة سخونة + تنقية البشرة + تسريحة',
    description_ar: 'قصة فاد + منشفة ساخنة + تنظيف البشرة + تصفيف',
    includes: ['cut_fade', 'beard_hot_towel', 'face_clean', 'styling'],
    price: 200,
    duration: 120,
  },
  { key: 'pack_father_son', title_darja: 'الباب و ولدو', title_ar: 'الأب والابن', includes: ['cut_classic', 'kids_cut'], price: 60, duration: 55 },
  { key: 'pack_kids_weekend', title_darja: 'عرض الدراري (السبت و الحد)', title_ar: 'عرض الأطفال (نهاية الأسبوع)', includes: ['kids_cut'], price: 25, duration: 25, days: [6, 0] },
  { key: 'pack_morning', title_darja: 'عرض الصباح', title_ar: 'عرض الصباح', includes: ['cut_classic'], price: 35, duration: 30, days: [1, 2, 3, 4], start: '09:00', end: '12:00' },
];

/** Payload rows for the server (`bulk_catalog`): offers reference services by Darja name. */
export function presetPayload(serviceKeys: string[], offerKeys: string[], prices: Record<string, number> = {}) {
  const byKey = Object.fromEntries(SERVICE_PRESETS.map((s) => [s.key, s]));
  const services = SERVICE_PRESETS.filter((s) => serviceKeys.includes(s.key)).map((s, i) => ({
    name_darja: s.name_darja,
    name_ar: s.name_ar,
    emoji: s.icon,
    duration_minutes: s.duration,
    price: prices[s.key] ?? s.price,
    sort_order: i + 1,
  }));
  const offers = OFFER_PRESETS.filter((o) => offerKeys.includes(o.key)).map((o) => ({
    title_darja: o.title_darja,
    title_ar: o.title_ar,
    description_darja: o.description_darja ?? null,
    description_ar: o.description_ar ?? null,
    days_of_week: o.days?.length ? o.days : null,
    start_time: o.start ?? null,
    end_time: o.end ?? null,
    price: prices[o.key] ?? o.price,
    duration_minutes: o.duration,
    include_names: o.includes.map((k) => byKey[k]?.name_darja).filter(Boolean) as string[],
  }));
  return { services, offers };
}

export const DEFAULT_SERVICE_KEYS = SERVICE_PRESETS.filter((s) => s.byDefault).map((s) => s.key);
export const DEFAULT_OFFER_KEYS = OFFER_PRESETS.filter((o) => o.byDefault).map((o) => o.key);
