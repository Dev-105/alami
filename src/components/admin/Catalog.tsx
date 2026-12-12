'use client';
import { useState } from 'react';
import { usePrefs } from '@/components/Providers';
import { Badge, Button, Card, Field, Input, Modal, Select, Toggle } from '@/components/ui';
import { cx, money } from '@/lib/format';
import { dayNames } from '@/config/i18n';
import type { ServiceBubble, SpecialOffer } from '@/lib/types';
import type { Act, AdminData } from './shared';
import { Ico, Icon3D, SERVICE_ICONS, serviceIcon } from '../Icon';
import { CatalogPresets } from './CatalogPresets';
import { GamesAdmin, StoreAdmin } from './Loyalty';
import { Tabs } from '@/components/ui';

export function CatalogPanel({ data, act }: { data: AdminData; act: Act }) {
  const { t, lang } = usePrefs();
  const [branchId, setBranchId] = useState(data.branches[0]?.id ?? '');
  const [svc, setSvc] = useState<Partial<ServiceBubble> | null>(null);
  const [offer, setOffer] = useState<Partial<SpecialOffer> | null>(null);
  const [presets, setPresets] = useState(false);
  const [view, setView] = useState<'catalog' | 'games' | 'store'>('catalog');
  const services = data.services.filter((s) => s.branch_id === branchId);
  const offers = data.offers.filter((o) => o.branch_id === branchId);
  const names = dayNames(lang);

  const points = data.settings?.points_enabled !== false;
  // Offers & services · Games · Points store (one section, three views)
  const sections = points && (
    <Tabs<'catalog' | 'games' | 'store'>
      value={view}
      onChange={setView}
      tabs={[
        { id: 'catalog', label: <><Ico name="scissors" /> {t('catalog')}</> },
        { id: 'games', label: <><Ico name="trophy" /> {t('gamesTitle')}</> },
        { id: 'store', label: <><Ico name="coin" /> {t('coinsAndStore')}</> },
      ]}
    />
  );
  if (points && view === 'games')
    return (
      <div className="space-y-4">
        {sections}
        <GamesAdmin data={data} act={act} />
      </div>
    );
  if (points && view === 'store')
    return (
      <div className="space-y-4">
        {sections}
        <StoreAdmin data={data} act={act} />
      </div>
    );

  return (
    <div className="space-y-4">
      {sections}
      <div className="flex flex-wrap items-center gap-2">
        <Select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="max-w-xs">
          {data.branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
        {/* Ready-made services & offers (or a copy of another salon) → only edit prices */}
        <Button variant="soft" disabled={!branchId} onClick={() => setPresets(true)}>
          <Ico name="tags" /> {t('presetsButton')}
        </Button>
      </div>
      {services.length === 0 && offers.length === 0 && branchId && (
        <Card className="flex flex-wrap items-center gap-3 border-brand-500/50 bg-brand-50 dark:bg-brand-500/10">
          <Icon3D name="tags" tone="amber" size="sm" />
          <p className="min-w-0 flex-1 text-sm font-bold">{t('presetsEmpty')}</p>
          <Button size="sm" onClick={() => setPresets(true)}>
            <Ico name="plus" /> {t('presetsButton')}
          </Button>
        </Card>
      )}

      <Card>
        <div className="mb-3 flex items-center gap-2">
          <h2 className="flex items-center gap-2 flex-1 text-lg font-extrabold"><Icon3D name="scissors" size="sm" /> {t('services')}</h2>
          <Button size="sm" onClick={() => setSvc({ branch_id: branchId, emoji: 'scissors', duration_minutes: 30, price: 40, sort_order: services.length + 1, is_active: true })}>
            <Ico name="plus" /> {t('newItem')}
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          {services.map((s) => (
            <button
              key={s.id}
              onClick={() => setSvc(s)}
              className={cx('rounded-full border-2 px-3 py-1.5 text-sm font-bold', s.is_active ? 'border-brand-500' : 'border-dashed border-zinc-400 opacity-50')}
            >
              {s.is_preselected && <Ico name="stars" className="text-brand-500" />} <Ico name={serviceIcon(s.emoji)} /> {lang === 'ar' ? s.name_ar : s.name_darja} · <span className="num">{money(s.price)} · {s.duration_minutes}′</span>
            </button>
          ))}
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex items-center gap-2">
          <h2 className="flex items-center gap-2 flex-1 text-lg font-extrabold"><Icon3D name="gift" size="sm" /> {t('offers')}</h2>
          <Button
            size="sm"
            onClick={() => setOffer({ branch_id: branchId, days_of_week: [0], price: 60, duration_minutes: 45, included_service_ids: [], is_active: true, show_to_clients: true })}
          >
            <Ico name="plus" /> {t('newItem')}
          </Button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {offers.map((o) => (
            <button key={o.id} onClick={() => setOffer(o)} className={cx('rounded-2xl border-2 p-3 text-start', o.is_active ? 'border-brand-500' : 'border-dashed opacity-50')}>
              <div className="flex items-center gap-2 font-black">
                {lang === 'ar' ? o.title_ar : o.title_darja}
                <span className="num ms-auto">{money(o.price)}</span>
              </div>
              <div className="mt-1 flex flex-wrap gap-1 text-xs">
                <Badge>{o.days_of_week?.length ? o.days_of_week.map((d) => names[d]).join('، ') : t('everyDay')}</Badge>
                {o.start_time && (
                  <Badge>
                    {o.start_time.slice(0, 5)}–{o.end_time?.slice(0, 5)}
                  </Badge>
                )}
                {!o.show_to_clients && <Badge tone="red"><Ico name="hidden" size={12} /></Badge>}
              </div>
            </button>
          ))}
        </div>
      </Card>

      {presets && <CatalogPresets data={data} branchId={branchId} act={act} onClose={() => setPresets(false)} />}
      {svc && <ServiceModal value={svc} onClose={() => setSvc(null)} act={act} />}
      {offer && <OfferModal value={offer} services={services} onClose={() => setOffer(null)} act={act} />}
    </div>
  );
}

function ServiceModal({ value, onClose, act }: { value: Partial<ServiceBubble>; onClose: () => void; act: Act }) {
  const { t, ask } = usePrefs();
  const [f, setF] = useState(value);
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Modal open onClose={onClose} title={t('service')}>
      <div className="space-y-3">
        <div className="space-y-3">
          <Field label={t('emoji')}>
            <div className="flex flex-wrap gap-1.5">{SERVICE_ICONS.map((n) => (<button key={n} type="button" onClick={() => set('emoji', n)} className={cx('rounded-2xl p-0.5 transition', serviceIcon(f.emoji) === n ? 'ring-2 ring-brand-500' : 'opacity-60 hover:opacity-100')}><Icon3D name={n} size="sm" /></button>))}</div>
          </Field>
          <Field label={t('nameDarja')}>
            <Input value={f.name_darja ?? ''} onChange={(e) => set('name_darja', e.target.value)} />
          </Field>
        </div>
        <Field label={t('nameAr')}>
          <Input value={f.name_ar ?? ''} onChange={(e) => set('name_ar', e.target.value)} />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label={t('price')}>
            <Input type="number" value={f.price ?? 0} onChange={(e) => set('price', Number(e.target.value))} dir="ltr" />
          </Field>
          <Field label={t('duration')}>
            <Input type="number" value={f.duration_minutes ?? 30} onChange={(e) => set('duration_minutes', Number(e.target.value))} dir="ltr" />
          </Field>
          <Field label={t('order')}>
            <Input type="number" value={f.sort_order ?? 0} onChange={(e) => set('sort_order', Number(e.target.value))} dir="ltr" />
          </Field>
        </div>
        <Toggle checked={f.is_active !== false} onChange={(v) => set('is_active', v)} label={t('active')} />
        {/* pre-chosen for customers: booking is one tap faster */}
        <Toggle checked={!!f.is_preselected} onChange={(v) => set('is_preselected', v)} label={t('preselectedService')} />
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => act({ type: 'upsert_service', ...f }).then(onClose).catch(() => null)}>
            {t('save')}
          </Button>
          {f.id && (
            <Button
              variant="danger"
              title={t('delete')}
              onClick={async () =>
                (await ask({ message: `${f.name_darja ?? ''} — ${t('confirmDeleteService')}`, danger: true, confirmLabel: t('delete') })) &&
                act({ type: 'delete_service', id: f.id }).then(onClose).catch(() => null)
              }
            >
              <Ico name="trash" /> {t('delete')}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function OfferModal({ value, services, onClose, act }: { value: Partial<SpecialOffer>; services: ServiceBubble[]; onClose: () => void; act: Act }) {
  const { t, lang, ask } = usePrefs();
  const [f, setF] = useState(value);
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const days = f.days_of_week ?? [];
  const inc = f.included_service_ids ?? [];
  return (
    <Modal open onClose={onClose} title={t('offers')} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('nameDarja')}>
          <Input value={f.title_darja ?? ''} onChange={(e) => set('title_darja', e.target.value)} />
        </Field>
        <Field label={t('nameAr')}>
          <Input value={f.title_ar ?? ''} onChange={(e) => set('title_ar', e.target.value)} />
        </Field>
        <Field label={`${t('description')} (darja)`}>
          <Input value={f.description_darja ?? ''} onChange={(e) => set('description_darja', e.target.value)} />
        </Field>
        <Field label={`${t('description')} (ar)`}>
          <Input value={f.description_ar ?? ''} onChange={(e) => set('description_ar', e.target.value)} />
        </Field>
        <Field label={t('price')}>
          <Input type="number" value={f.price ?? 0} onChange={(e) => set('price', Number(e.target.value))} dir="ltr" />
        </Field>
        <Field label={t('duration')}>
          <Input type="number" value={f.duration_minutes ?? 45} onChange={(e) => set('duration_minutes', Number(e.target.value))} dir="ltr" />
        </Field>
        <Field label={`${t('offerHours')} – ${t('from')}`}>
          <Input type="time" value={f.start_time?.slice(0, 5) ?? ''} onChange={(e) => set('start_time', e.target.value || null)} dir="ltr" />
        </Field>
        <Field label={`${t('offerHours')} – ${t('to')}`}>
          <Input type="time" value={f.end_time?.slice(0, 5) ?? ''} onChange={(e) => set('end_time', e.target.value || null)} dir="ltr" />
        </Field>
        <Field label={t('validFrom')}>
          <Input type="date" value={f.valid_from ?? ''} onChange={(e) => set('valid_from', e.target.value || null)} dir="ltr" />
        </Field>
        <Field label={t('validTo')}>
          <Input type="date" value={f.valid_to ?? ''} onChange={(e) => set('valid_to', e.target.value || null)} dir="ltr" />
        </Field>
      </div>
      <div className="mt-3">
        <div className="label">{t('offerDays')}</div>
        <div className="flex flex-wrap gap-1.5">
          {dayNames(lang).map((n, i) => (
            <button
              key={i}
              onClick={() => set('days_of_week', days.includes(i) ? days.filter((x) => x !== i) : [...days, i].sort())}
              className={cx('rounded-lg border px-2 py-1 text-xs font-bold', days.includes(i) ? 'border-brand-500 bg-brand-500 text-zinc-950' : 'border-zinc-300 dark:border-zinc-700')}
            >
              {n}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3">
        <div className="label">{t('includedServices')}</div>
        <div className="flex flex-wrap gap-1.5">
          {services.map((s) => (
            <button
              key={s.id}
              onClick={() => set('included_service_ids', inc.includes(s.id) ? inc.filter((x) => x !== s.id) : [...inc, s.id])}
              className={cx('rounded-full border px-2.5 py-1 text-xs font-bold', inc.includes(s.id) ? 'border-brand-500 bg-brand-500 text-zinc-950' : 'border-zinc-300 dark:border-zinc-700')}
            >
              <Ico name={serviceIcon(s.emoji)} /> {lang === 'ar' ? s.name_ar : s.name_darja}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-4">
        <Toggle checked={f.is_active !== false} onChange={(v) => set('is_active', v)} label={t('active')} />
        <Toggle checked={f.show_to_clients !== false} onChange={(v) => set('show_to_clients', v)} label={t('showToClients')} />
      </div>
      <div className="mt-4 flex gap-2">
        <Button className="flex-1" onClick={() => act({ type: 'upsert_offer', ...f }).then(onClose).catch(() => null)}>
          {t('save')}
        </Button>
        {f.id && (
          <Button variant="danger" onClick={async () => (await ask({ message: t('confirmDelete'), danger: true, confirmLabel: t('delete') })) && act({ type: 'delete_offer', id: f.id }).then(onClose).catch(() => null)}>
            <Ico name="trash" />           </Button>
        )}
      </div>
    </Modal>
  );
}
