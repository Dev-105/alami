'use client';
import { useMemo, useState } from 'react';
import { usePrefs } from '@/components/Providers';
import { Badge, Button, Input, Modal, Select, Tabs } from '@/components/ui';
import { cx, money } from '@/lib/format';
import { OFFER_PRESETS, PRESET_CATEGORIES, SERVICE_PRESETS, presetPayload } from '@/config/presets';
import type { Act, AdminData } from './shared';
import { Ico, serviceIcon } from '../Icon';

const norm = (s: string) => s.trim().replace(/\s+/g, ' ');

/**
 * "العروض والخدمات" quick setup: tick ready-made services / offers (prices editable) or
 * copy another salon's catalog. Items the salon already has are shown as "already there".
 */
export function CatalogPresets({ data, branchId, act, onClose }: { data: AdminData; branchId: string; act: Act; onClose: () => void }) {
  const { t, lang } = usePrefs();
  const [mode, setMode] = useState<'presets' | 'copy'>('presets');
  const has = useMemo(() => new Set(data.services.filter((s) => s.branch_id === branchId).map((s) => norm(s.name_darja))), [data.services, branchId]);
  const hasOffer = useMemo(() => new Set(data.offers.filter((o) => o.branch_id === branchId).map((o) => norm(o.title_darja))), [data.offers, branchId]);

  // ---- presets
  const [pick, setPick] = useState<Set<string>>(
    () => new Set([...SERVICE_PRESETS.filter((s) => s.byDefault && !has.has(norm(s.name_darja))).map((s) => s.key), ...OFFER_PRESETS.filter((o) => o.byDefault && !hasOffer.has(norm(o.title_darja))).map((o) => o.key)]),
  );
  const [prices, setPrices] = useState<Record<string, number>>({});
  const toggle = (k: string) =>
    setPick((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  // ---- copy from another salon
  const others = data.branches.filter((b) => b.id !== branchId && data.services.some((s) => s.branch_id === b.id));
  const [source, setSource] = useState(others[0]?.id ?? '');
  const srcServices = data.services.filter((s) => s.branch_id === source && s.is_active);
  const srcOffers = data.offers.filter((o) => o.branch_id === source);
  const [copyPick, setCopyPick] = useState<Set<string> | null>(null);
  const copySel = copyPick ?? new Set([...srcServices.filter((s) => !has.has(norm(s.name_darja))).map((s) => s.id), ...srcOffers.filter((o) => !hasOffer.has(norm(o.title_darja))).map((o) => o.id)]);
  const toggleCopy = (id: string) => {
    const n = new Set(copySel);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setCopyPick(n);
  };

  const count = mode === 'presets' ? pick.size : copySel.size;

  async function submit() {
    let services: unknown[] = [];
    let offers: unknown[] = [];
    if (mode === 'presets') {
      const p = presetPayload([...pick], [...pick], prices);
      services = p.services;
      offers = p.offers;
    } else {
      const nameById = Object.fromEntries(srcServices.map((s) => [s.id, s.name_darja]));
      services = srcServices
        .filter((s) => copySel.has(s.id))
        .map((s) => ({ name_darja: s.name_darja, name_ar: s.name_ar, emoji: s.emoji, duration_minutes: s.duration_minutes, price: s.price, sort_order: s.sort_order }));
      offers = srcOffers
        .filter((o) => copySel.has(o.id))
        .map((o) => ({
          ...o,
          include_names: o.included_service_ids.map((id) => nameById[id] ?? data.services.find((s) => s.id === id)?.name_darja).filter(Boolean),
        }));
    }
    await act({ type: 'bulk_catalog', branch_id: branchId, services, offers });
    onClose();
    return true;
  }

  const row = (key: string, checked: boolean, exists: boolean, onToggle: () => void, body: React.ReactNode, price: number, onPrice?: (v: number) => void) => (
    <li key={key} className={cx('flex items-center gap-2 rounded-xl border p-2', checked ? 'border-brand-500 bg-brand-500/10' : 'border-zinc-200 dark:border-zinc-800', exists && 'opacity-50')}>
      <input type="checkbox" className="h-4 w-4 accent-amber-500" checked={checked} disabled={exists} onChange={onToggle} />
      <div className="min-w-0 flex-1 text-sm" onClick={exists ? undefined : onToggle}>
        {body}
      </div>
      {exists ? (
        <Badge>{t('presetExists')}</Badge>
      ) : onPrice ? (
        <div className="flex items-center gap-1">
          <Input type="number" min={0} value={price} onChange={(e) => onPrice(Number(e.target.value))} className="!w-20 !py-1 text-center" dir="ltr" />
          <span className="text-xs text-zinc-500">DH</span>
        </div>
      ) : (
        <span className="num text-sm font-black">{money(price)}</span>
      )}
    </li>
  );

  return (
    <Modal open onClose={onClose} title={<><Ico name="tags" /> {t('presetsTitle')}</>} wide>
      <Tabs<'presets' | 'copy'>
        value={mode}
        onChange={setMode}
        tabs={[
          { id: 'presets', label: t('presetsReady') },
          ...(others.length ? [{ id: 'copy' as const, label: t('presetsCopy') }] : []),
        ]}
      />
      <p className="my-3 text-xs text-zinc-500">{mode === 'presets' ? t('presetsHint') : t('presetsCopyHint')}</p>

      {mode === 'presets' && (
        <div className="max-h-[55vh] space-y-4 overflow-y-auto pe-1">
          {PRESET_CATEGORIES.map((c) => {
            const items = SERVICE_PRESETS.filter((s) => s.cat === c.id);
            return (
              <section key={c.id}>
                <div className="mb-1.5 flex items-center gap-2 text-sm font-black">
                  <Ico name={c.icon} /> {lang === 'ar' ? c.ar : c.darja}
                  <button
                    className="ms-auto text-xs font-bold text-brand-600 underline dark:text-brand-400"
                    onClick={() => setPick((s) => new Set([...s, ...items.filter((i) => !has.has(norm(i.name_darja))).map((i) => i.key)]))}
                  >
                    {t('selectAll')}
                  </button>
                </div>
                <ul className="grid gap-1.5 sm:grid-cols-2">
                  {items.map((s) =>
                    row(
                      s.key,
                      pick.has(s.key),
                      has.has(norm(s.name_darja)),
                      () => toggle(s.key),
                      <>
                        <div className="truncate font-bold">
                          <Ico name={s.icon} size={13} /> {lang === 'ar' ? s.name_ar : s.name_darja}
                        </div>
                        <div className="num text-xs text-zinc-500">{s.duration}′</div>
                      </>,
                      prices[s.key] ?? s.price,
                      (v) => setPrices((p) => ({ ...p, [s.key]: v })),
                    ),
                  )}
                </ul>
              </section>
            );
          })}
          <section>
            <div className="mb-1.5 flex items-center gap-2 text-sm font-black">
              <Ico name="gift" /> {t('offers')}
            </div>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {OFFER_PRESETS.map((o) =>
                row(
                  o.key,
                  pick.has(o.key),
                  hasOffer.has(norm(o.title_darja)),
                  () => toggle(o.key),
                  <>
                    <div className="truncate font-bold">{lang === 'ar' ? o.title_ar : o.title_darja}</div>
                    <div className="truncate text-xs text-zinc-500">
                      {o.includes.map((k) => SERVICE_PRESETS.find((s) => s.key === k)).map((s) => (s ? (lang === 'ar' ? s.name_ar : s.name_darja) : '')).join(' + ')}
                      {o.start && ` · ${o.start}–${o.end}`}
                    </div>
                  </>,
                  prices[o.key] ?? o.price,
                  (v) => setPrices((p) => ({ ...p, [o.key]: v })),
                ),
              )}
            </ul>
            <p className="mt-1.5 text-[11px] text-zinc-500">{t('presetsOfferNote')}</p>
          </section>
        </div>
      )}

      {mode === 'copy' && (
        <div className="space-y-3">
          <Select value={source} onChange={(e) => (setSource(e.target.value), setCopyPick(null))}>
            {others.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
          <div className="max-h-[50vh] space-y-3 overflow-y-auto pe-1">
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {srcServices.map((s) =>
                row(
                  s.id,
                  copySel.has(s.id),
                  has.has(norm(s.name_darja)),
                  () => toggleCopy(s.id),
                  <div className="truncate font-bold">
                    <Ico name={serviceIcon(s.emoji)} size={13} /> {lang === 'ar' ? s.name_ar : s.name_darja}
                  </div>,
                  s.price,
                ),
              )}
            </ul>
            {srcOffers.length > 0 && (
              <ul className="grid gap-1.5 sm:grid-cols-2">
                {srcOffers.map((o) =>
                  row(
                    o.id,
                    copySel.has(o.id),
                    hasOffer.has(norm(o.title_darja)),
                    () => toggleCopy(o.id),
                    <div className="truncate font-bold">
                      <Ico name="gift" size={13} /> {lang === 'ar' ? o.title_ar : o.title_darja}
                    </div>,
                    o.price,
                  ),
                )}
              </ul>
            )}
          </div>
        </div>
      )}

      <Button className="mt-4 w-full" disabled={count === 0} onClick={submit}>
        <Ico name="plus" /> {t('presetsAdd', { n: count })}
      </Button>
    </Modal>
  );
}
