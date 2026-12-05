'use client';
import { DayOffAdminModal } from './Loyalty';
import { RewardsPanel } from './Rewards';
import { FeedbackSection, unseenFeedback } from './Feedback';
import type { DayOff } from '@/lib/types';
import Link from 'next/link';
import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { usePrefs } from '@/components/Providers';
import { ActionButton, Badge, Button, Card, Field, Input, Modal, Select, Tabs, Toggle } from '@/components/ui';
import { cx, money } from '@/lib/format';
import { alamiConfig } from '@/config/alami.config';
import type { Barber, Branch } from '@/lib/types';
import type { Act, AdminData } from './shared';
import { Ico, Icon3D } from '../Icon';
import { rememberReturn } from '@/lib/walletNav';

// ---------------------------------------------------------------------------
export function BranchesPanel({ data, act }: { data: AdminData; act: Act }) {
  const { t } = usePrefs();
  const [edit, setEdit] = useState<Partial<Branch> | null>(null);
  const merged = data.settings?.merge_expenses === true;
  const mergedServices = data.settings?.merge_services === true;
  return (
    <div className="space-y-3">
      {/* «دمج : المصاريف»: one pool of expenses for all salons, revenue stays per salon */}
      <Card className={cx('flex flex-wrap items-center gap-3', merged && 'border-2 border-brand-500/60')}>
        <Icon3D name="cart" tone={merged ? 'amber' : 'zinc'} size="sm" />
        <div className="min-w-0 flex-1">
          <div className="font-black">{t('mergeExpenses')}</div>
          <div className="text-xs text-zinc-500">{merged ? t('mergeExpensesOn') : t('mergeExpensesHint')}</div>
        </div>
        <Toggle checked={merged} onChange={(v) => act({ type: 'set_setting', key: 'merge_expenses', value: v }).catch(() => null)} label="" />
      </Card>
      {/* «دمج : الخدمات»: the services of all salons are offered in every salon */}
      <Card className={cx('flex flex-wrap items-center gap-3', mergedServices && 'border-2 border-brand-500/60')}>
        <Icon3D name="scissors" tone={mergedServices ? 'amber' : 'zinc'} size="sm" />
        <div className="min-w-0 flex-1">
          <div className="font-black">{t('mergeServices')}</div>
          <div className="text-xs text-zinc-500">{mergedServices ? t('mergeServicesOn') : t('mergeServicesHint')}</div>
        </div>
        <Toggle checked={mergedServices} onChange={(v) => act({ type: 'set_setting', key: 'merge_services', value: v }).catch(() => null)} label="" />
      </Card>
      <Button onClick={() => setEdit({ open_time: '09:00', close_time: '21:00', default_slot_minutes: 35, next_day_booking_enabled: true, is_active: true })}>
        <Ico name="plus" /> {t('branch')}
      </Button>
      <div className="grid gap-3 sm:grid-cols-2">
        {data.branches.map((b) => (
          <Card key={b.id} className={cx(!b.is_active && 'opacity-50')}>
            <div className="flex items-center gap-2">
              <div className="flex-1 text-lg font-black"><Ico name="shop" /> {b.name}</div>
              {!b.is_active && <Badge tone="red">{t('frozen')}</Badge>}
              <Button size="sm" variant="ghost" onClick={() => setEdit(b)}>
                <Ico name="edit" />               </Button>
            </div>
            <div className="mt-1 text-sm text-zinc-500"><Ico name="location" /> {b.address}</div>
            <div className="num mt-1 text-sm">
              {b.open_time.slice(0, 5)} → {b.close_time.slice(0, 5)} · {b.default_slot_minutes} {t('minShort')}
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-sm">
              <Link className="font-bold text-brand-600 underline dark:text-brand-400" href={`/salon/${b.slug}`} target="_blank">
                /salon/{b.slug}
              </Link>
              <Badge tone={b.next_day_booking_enabled ? 'green' : 'zinc'}>
                {t('nextDayBooking')}: {b.next_day_booking_enabled ? t('yes') : t('no')}
              </Badge>
            </div>
            <SalonQr slug={b.slug} />
            {/* A4 promotional poster with this salon's QR → print-ready PDF */}
            <Link
              href={`/admin/poster/${b.slug}`}
              onClick={rememberReturn}
              className="btn3d btn3d-primary mt-3 inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm font-bold"
            >
              <Ico name="qr" size={14} /> {t('posterButton')}
            </Link>
          </Card>
        ))}
      </div>
      {edit && <BranchModal value={edit} onClose={() => setEdit(null)} act={act} />}
    </div>
  );
}

function SalonQr({ slug }: { slug: string }) {
  const [show, setShow] = useState(false);
  const url = typeof window !== 'undefined' ? `${window.location.origin}/salon/${slug}` : '';
  return (
    <div className="mt-2">
      <button className="text-xs font-bold text-zinc-500 underline" onClick={() => setShow((s) => !s)}>
        QR
      </button>
      {show && (
        <div className="mt-2 inline-block rounded-xl bg-white p-2">
          <QRCodeSVG value={url} size={140} />
        </div>
      )}
    </div>
  );
}

function BranchModal({ value, onClose, act }: { value: Partial<Branch>; onClose: () => void; act: Act }) {
  const { t } = usePrefs();
  const [f, setF] = useState<Partial<Branch>>(value);
  const set = (k: keyof Branch, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Modal open onClose={onClose} title={t('branch')} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('name')}>
          <Input value={f.name ?? ''} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <Field label={t('slug')} hint="salon-1">
          <Input value={f.slug ?? ''} onChange={(e) => set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))} dir="ltr" />
        </Field>
        <Field label={t('address')}>
          <Input value={f.address ?? ''} onChange={(e) => set('address', e.target.value)} />
        </Field>
        <Field label={t('mapLink')}>
          <Input value={f.location_url ?? ''} onChange={(e) => set('location_url', e.target.value)} dir="ltr" />
        </Field>
        <Field label={t('phone')}>
          <Input value={f.phone ?? ''} onChange={(e) => set('phone', e.target.value)} dir="ltr" />
        </Field>
        <Field label={t('slotMinutes')}>
          <Input type="number" value={f.default_slot_minutes ?? 35} onChange={(e) => set('default_slot_minutes', Number(e.target.value))} dir="ltr" />
        </Field>
        <Field label={t('openTime')}>
          <Input type="time" value={(f.open_time ?? '09:00').slice(0, 5)} onChange={(e) => set('open_time', e.target.value)} dir="ltr" />
        </Field>
        <Field label={t('closeTime')}>
          <Input type="time" value={(f.close_time ?? '21:00').slice(0, 5)} onChange={(e) => set('close_time', e.target.value)} dir="ltr" />
        </Field>
      </div>
      <div className="mt-3 flex flex-wrap gap-4">
        <Toggle checked={!!f.next_day_booking_enabled} onChange={(v) => set('next_day_booking_enabled', v)} label={t('nextDayBooking')} />
        <Toggle checked={f.is_active !== false} onChange={(v) => set('is_active', v)} label={t('active')} />
      </div>
      <Button className="mt-4 w-full" onClick={() => act({ type: 'upsert_branch', ...f }).then(onClose).catch(() => null)}>
        {t('save')}
      </Button>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
export function BarbersPanel({ data, act }: { data: AdminData; act: Act }) {
  const [offEdit, setOffEdit] = useState<{ barberId: string; value: DayOff | null } | null>(null);
  const { t, ask } = usePrefs();
  const [edit, setEdit] = useState<(Partial<Barber> & { pin?: string }) | null>(null);
  const [qr, setQr] = useState<Barber | null>(null);
  const branchName = Object.fromEntries(data.branches.map((b) => [b.id, b.name]));
  // top bar: barbers | reviews & complaints (entering the second one marks everything as seen)
  const [view, setView] = useState<'barbers' | 'feedback'>('barbers');
  const unseen = view === 'feedback' ? 0 : unseenFeedback(data);
  const bar = (
    <Tabs
      value={view}
      onChange={setView}
      tabs={[
        { id: 'barbers', label: <><Ico name="barber" /> {t('barbersTab')}</> },
        {
          id: 'feedback',
          label: (
            <>
              <Ico name="stars" /> {t('feedbackTab')}
              {unseen > 0 && <span className="feedback-tab-dot num">{unseen}</span>}
            </>
          ),
        },
      ]}
    />
  );
  if (view === 'feedback')
    return (
      <div className="space-y-3">
        {bar}
        <FeedbackSection data={data} />
      </div>
    );

  return (
    <div className="space-y-3">
      {bar}
      {/* rewards (hidden bonus): choose barbers, min / max – apply daily, today only, or remove */}
      <RewardsPanel data={data} act={act} />
      <Button
        onClick={() =>
          setEdit({ branch_id: data.branches[0]?.id, commission_rate: alamiConfig.money.defaultCommissionRate, chair_number: 1 })
        }
      >
        <Ico name="plus" /> {t('barber')}
      </Button>
      <div className="grid gap-3 sm:grid-cols-2">
        {data.barbers.map((b) => {
          const off = data.daysOff.find((x) => x.barber_id === b.id && x.start_date <= data.today && x.end_date >= data.today);
          return (
            <Card key={b.id} className={cx(b.is_frozen && 'opacity-60')}>
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-lg font-black"><Ico name="scissors" /> {b.display_name}</div>
                  <div className="text-xs text-zinc-500">
                    {branchName[b.branch_id]} · {t('chair', { n: b.chair_number })} · {b.commission_rate}%
                  </div>
                </div>
                {b.is_frozen && <Badge tone="red">{t('frozen')}</Badge>}
                {off && <Badge tone="amber"><Ico name="vacation" /> {off.end_date}</Badge>}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                <div className={cx('rounded-xl p-2', b.wallet_balance < 0 ? 'bg-red-500/10 text-red-600 dark:text-red-400' : 'bg-emerald-500/10')}>
                  {t('balance')}
                  {b.wallet_balance < 0 && ` (${t('negativeBalance')})`}
                  <div className="num text-end text-lg font-black">{money(b.wallet_balance)}</div>
                </div>
                <div className="rounded-xl bg-zinc-100 p-2 dark:bg-zinc-800">
                  {t('savings')}
                  <div className="num text-end text-lg font-black">{money(b.saved_rollover_balance)}</div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {/* client-side navigation (prefetched); remembers this screen + scroll for the way back */}
                <Link
                  href={`/admin/barber/${b.barber_qr_code}`}
                  onClick={rememberReturn}
                  className="btn3d btn3d-primary inline-flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm font-bold"
                >
                  <Ico name="wallet" /> {t('openLedger')}
                </Link>
                <Button size="sm" variant="soft" onClick={() => setQr(b)}>
                  <Ico name="key" /> {t('loginQr')}
                </Button>
                <Button size="sm" variant="soft" onClick={() => setEdit(b)}>
                  <Ico name="edit" />                 </Button>
                {off && (
                  <Button size="sm" variant="success" onClick={() => act({ type: 'barber_return_now', id: b.id }).catch(() => null)}>
                    <Ico name="back" /> {t('returnNow')}
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => act({ type: 'freeze_barber', id: b.id, frozen: !b.is_frozen }).catch(() => null)}>
                  {b.is_frozen ? t('unfreeze') : t('freeze')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-red-600"
                  onClick={async () => (await ask({ message: `${b.display_name} — ${t('confirmDelete')}`, danger: true, confirmLabel: t('delete') })) && act({ type: 'delete_barber', id: b.id }).catch(() => null)}
                >
                  <Ico name="trash" />                 </Button>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <button className="inline-flex items-center gap-1 text-xs font-bold text-brand-600 underline dark:text-brand-400" onClick={() => setOffEdit({ barberId: b.id, value: null })}>
                  <Ico name="vacation" size={12} /> {t('addDayOff')}
                </button>
              </div>
              {data.daysOff
                .filter((x) => x.barber_id === b.id)
                .map((x) => (
                  <div key={x.id} className="mt-2 flex items-center gap-2 text-xs text-zinc-500">
                    <Ico name="vacation" /> <span className="num">{x.start_date} → {x.end_date}</span> {x.reason}
                    <button className="ms-auto rounded p-1 hover:text-brand-600" title={t('edit')} aria-label={t('edit')} onClick={() => setOffEdit({ barberId: b.id, value: x })}>
                      <Ico name="edit" size={12} />
                    </button>
                    <ActionButton iconOnly className="text-red-600" onClick={async () => (await ask({ message: t('confirmDelete'), danger: true, confirmLabel: t('delete') })) && act({ type: 'delete_day_off', id: x.id }).catch(() => null)}>
                      <Ico name="x" />
                    </ActionButton>
                  </div>
                ))}
            </Card>
          );
        })}
      </div>

      {edit && <BarberModal value={edit} data={data} onClose={() => setEdit(null)} act={act} />}
      {offEdit && <DayOffAdminModal barberId={offEdit.barberId} value={offEdit.value} act={act} onClose={() => setOffEdit(null)} />}
      <Modal open={!!qr} onClose={() => setQr(null)} title={`${t('loginQr')} · ${qr?.display_name ?? ''}`}>
        {qr && <LoginQr barber={qr} act={act} onDone={() => setQr(null)} />}
      </Modal>
    </div>
  );
}

/**
 * Barber quick-login QR (owner prints it / shows it once to the barber).
 * The ledger QR is NOT here: it is on the barber's own screen and the owner scans it.
 */
function LoginQr({ barber, act, onDone }: { barber: Barber; act: Act; onDone: () => void }) {
  const { t, ask } = usePrefs();
  const url = typeof window !== 'undefined' && barber.login_token ? `${window.location.origin}/b/${barber.login_token}` : '';
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <Icon3D name="key" tone="amber" size="lg" />
      {url ? (
        <div className="rounded-3xl bg-white p-4 shadow-xl">
          <QRCodeSVG value={url} size={230} />
        </div>
      ) : (
        <p className="text-sm text-red-600">{t('setupMigration')}</p>
      )}
      <p className="text-sm text-zinc-500">{t('loginQrHint')}</p>
      <p className="flex items-center gap-1 text-xs text-zinc-400">
        <Ico name="info" size={12} /> {t('ledgerQrOwnerHint')}
      </p>
      <Button
        size="sm"
        variant="danger"
        onClick={async () => (await ask({ message: t('regenerateLoginQr'), danger: true })) && act({ type: 'regenerate_login_qr', id: barber.id }).then(onDone).catch(() => null)}
      >
        <Ico name="regenerate" /> {t('regenerateLoginQr')}
      </Button>
    </div>
  );
}

function BarberModal({ value, data, onClose, act }: { value: Partial<Barber> & { pin?: string }; data: AdminData; onClose: () => void; act: Act }) {
  const { t } = usePrefs();
  const [f, setF] = useState(value);
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const [bonusOn, setBonusOn] = useState(false);
  const [bonusMin, setBonusMin] = useState('10');
  const [bonusMax, setBonusMax] = useState('15');
  return (
    <Modal open onClose={onClose} title={t('barber')}>
      <div className="space-y-3">
        <Field label={t('name')}>
          <Input value={f.display_name ?? ''} onChange={(e) => set('display_name', e.target.value)} />
        </Field>
        <Field label={t('branch')}>
          <Select value={f.branch_id ?? ''} onChange={(e) => set('branch_id', e.target.value)}>
            {data.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('chairNumber')}>
            <Input type="number" min={1} value={f.chair_number ?? 1} onChange={(e) => set('chair_number', Number(e.target.value))} dir="ltr" />
          </Field>
          <Field label={t('commissionRate')}>
            <Input type="number" min={0} max={100} value={f.commission_rate ?? 50} onChange={(e) => set('commission_rate', Number(e.target.value))} dir="ltr" />
          </Field>
        </div>
        <div className="flex gap-1.5">
          {alamiConfig.money.commissionPresets.map((p) => (
            <button key={p} onClick={() => set('commission_rate', p)} className={cx('chip px-3 py-1', f.commission_rate === p ? 'bg-brand-500 text-zinc-950' : 'bg-zinc-200 dark:bg-zinc-800')}>
              {p}%
            </button>
          ))}
        </div>
        <Field label={f.id ? t('newPin') : t('pin')}>
          <Input type="password" inputMode="numeric" value={f.pin ?? ''} onChange={(e) => set('pin', e.target.value)} dir="ltr" autoComplete="new-password" />
        </Field>

        {/* Hidden bonus right in the Add Barber flow (editable later from the barber's wallet) */}
        {!f.id && (
          <div className="space-y-3 rounded-2xl border border-violet-500/40 bg-violet-500/5 p-3">
            <div className="flex items-center gap-2">
              <Icon3D name="gift" tone="violet" size="sm" />
              <div className="flex-1 text-sm font-black">{t('bonusPool')}</div>
              <Toggle checked={bonusOn} onChange={setBonusOn} label={bonusOn ? t('active') : t('no')} />
            </div>
            <p className="text-xs text-zinc-500">{t('bonusPoolHint')}</p>
            {bonusOn && (
              <div className="grid grid-cols-2 gap-3">
                <Field label={t('bonusMin')}>
                  <Input type="number" min={0} value={bonusMin} onChange={(e) => setBonusMin(e.target.value)} dir="ltr" />
                </Field>
                <Field label={t('bonusMax')}>
                  <Input type="number" min={0} value={bonusMax} onChange={(e) => setBonusMax(e.target.value)} dir="ltr" />
                </Field>
              </div>
            )}
          </div>
        )}

        <Button
          className="w-full"
          disabled={!f.id && bonusOn && !(Number(bonusMax) > 0 && Number(bonusMax) >= Number(bonusMin))}
          onClick={() =>
            act({
              type: 'upsert_barber',
              ...f,
              ...(!f.id ? { bonus: { active: bonusOn, min: Number(bonusMin), max: Number(bonusMax) } } : {}),
            })
              .then(onClose)
              .catch(() => {})
          }
        >
          {t('save')}
        </Button>
      </div>
    </Modal>
  );
}
