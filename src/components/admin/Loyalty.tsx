'use client';
import { useState } from 'react';
import { usePrefs } from '@/components/Providers';
import { ActionButton, Badge, Button, Card, Field, Input, Modal, Select, Textarea, Toggle } from '@/components/ui';
import { Ico, Icon3D, type IconName } from '@/components/Icon';
import { cx, money } from '@/lib/format';
import { fmtDateTime } from '@/lib/time';
import type { DayOff, Game, GameKind, GamePrize, RewardType, StoreProduct } from '@/lib/types';
import { nameMaps, type Act, type AdminData } from './shared';
import { ChoiceChips, RewardBadge } from '../barber/Extras';
import { RedeemCodeEntry } from '../customer/Store';

/* ============================================================== requests (owner) */
export function RequestsAdmin({ data, act }: { data: AdminData; act: Act }) {
  const { t, ask } = usePrefs();
  const names = nameMaps(data);
  const reqs = data.requests ?? [];
  if (!reqs.length) return null;
  return (
    <Card className="anim-in space-y-2 border-2 border-violet-500/60">
      <h2 className="flex items-center gap-2 text-lg font-extrabold">
        <Icon3D name="ticket" tone="violet" size="sm" /> {t('requestsTitle')} <Badge tone="violet">{reqs.length}</Badge>
      </h2>
      <ul className="space-y-2">
        {reqs.map((r) => (
          <li key={r.id} className={cx('rounded-2xl border p-3', r.game_reward ? 'reward-card' : 'border-zinc-200 dark:border-zinc-800')}>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-black">{r.client_name}</span>
              {r.game_reward && <RewardBadge reward={r.game_reward} expected={Number(r.expected_price)} />}
              <Badge>{names.barber[r.barber_id] ?? '—'}</Badge>
              <Badge tone="violet">{r.service_date}</Badge>
              {r.client_phone && (
                <a href={`tel:${r.client_phone}`} className="num text-xs underline" dir="ltr">
                  {r.client_phone}
                </a>
              )}
            </div>
            <ChoiceChips t={r} services={data.services} offers={data.offers} />
            {r.request_note && <p className="mt-1 text-xs text-zinc-500">“{r.request_note}”</p>}
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="success" onClick={() => act({ type: 'approve_request', ticketId: r.id }, t('requestApproved')).catch(() => null)}>
                <Ico name="check" /> {t('approve')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-red-600"
                onClick={async () => (await ask({ message: t('rejectConfirm'), danger: true, confirmLabel: t('reject') })) && act({ type: 'reject_request', ticketId: r.id }).catch(() => null)}
              >
                <Ico name="x" /> {t('reject')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ============================================================== days off (owner) */
export function DayOffAdminModal({ barberId, value, act, onClose }: { barberId: string; value: DayOff | null; act: Act; onClose: () => void }) {
  const { t } = usePrefs();
  const [start, setStart] = useState(value?.start_date ?? '');
  const [end, setEnd] = useState(value?.end_date ?? '');
  const [reason, setReason] = useState(value?.reason ?? '');
  return (
    <Modal open onClose={onClose} title={value ? t('editDayOff') : t('addDayOff')}>
      <div className="space-y-3">
        <p className="text-xs text-zinc-500">{t('dayOffHint')}</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('from')}>
            <Input type="date" value={start} onChange={(e) => (setStart(e.target.value), (!end || e.target.value > end) && setEnd(e.target.value))} dir="ltr" />
          </Field>
          <Field label={t('to')}>
            <Input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} dir="ltr" />
          </Field>
        </div>
        <Field label={`${t('reason')} (${t('optional')})`}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={120} />
        </Field>
        <Button className="w-full" disabled={!start} onClick={() => act({ type: 'upsert_day_off', id: value?.id, barberId, start, end: end || start, reason }).then(onClose).catch(() => null)}>
          {t('save')}
        </Button>
      </div>
    </Modal>
  );
}

/* ============================================================== games (الألعاب) */
const KINDS: { id: GameKind; icon: IconName; key: 'gameWheel' | 'gameRaffle' | 'gameScratch' | 'gameQuiz' | 'gameGiftbox' }[] = [
  { id: 'wheel', icon: 'wheel', key: 'gameWheel' },
  { id: 'raffle', icon: 'dice', key: 'gameRaffle' },
  { id: 'scratch', icon: 'magic', key: 'gameScratch' },
  { id: 'quiz', icon: 'question', key: 'gameQuiz' },
  { id: 'giftbox', icon: 'gift', key: 'gameGiftbox' },
];
const REWARDS: { id: RewardType; key: 'rewardService' | 'rewardItem' | 'rewardPercent' | 'rewardCoins' }[] = [
  { id: 'service', key: 'rewardService' },
  { id: 'item', key: 'rewardItem' },
  { id: 'percent', key: 'rewardPercent' },
  { id: 'coins', key: 'rewardCoins' },
];
const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export function GamesAdmin({ data, act }: { data: AdminData; act: Act }) {
  const { t } = usePrefs();
  const [edit, setEdit] = useState<Partial<Game> | null>(null);
  const names = nameMaps(data);
  if (data.loyaltyReady === false) return <Card className="text-sm font-bold text-amber-700 dark:text-amber-300">{t('errMigration009')}</Card>;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <p className="flex-1 text-xs text-zinc-500">{t('gamesAdminHint')}</p>
        <Button
          size="sm"
          onClick={() => setEdit({ kind: 'wheel', is_active: true, show_countdown: true, max_winners: 3, win_chance: 20, require_phone: true, reward_type: 'percent', reward_value: 20, eligible_service_ids: [], questions: [] })}
        >
          <Ico name="plus" /> {t('newGame')}
        </Button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {(data.games ?? []).map((g) => {
          const k = KINDS.find((x) => x.id === g.kind)!;
          const ended = g.ends_at && Date.parse(g.ends_at) <= Date.now();
          return (
            <button key={g.id} onClick={() => setEdit(g)} className={cx('game-card rounded-2xl p-3 text-start transition hover:scale-[1.01]', (!g.is_active || ended) && 'opacity-50')}>
              <div className="flex items-center gap-2">
                <Ico name={k.icon} size={18} />
                <span className="flex-1 font-black">{g.title}</span>
                <Badge tone="violet">{t(k.key)}</Badge>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1 text-[11px]">
                <Badge>{g.branch_id ? names.branch[g.branch_id] : t('allBranches')}</Badge>
                <Badge tone="amber">{t('maxWinners')}: {g.max_winners}</Badge>
                <Badge>{g.win_chance}%</Badge>
                {g.ends_at && <Badge tone={ended ? 'red' : 'blue'}>{fmtDateTime(g.ends_at)}</Badge>}
              </div>
            </button>
          );
        })}
      </div>
      {edit && <GameModal value={edit} data={data} act={act} onClose={() => setEdit(null)} />}
    </div>
  );
}

const DEFAULT_PRIZES: Partial<Record<GameKind, GamePrize[]>> = {
  wheel: [
    { label: '-20%', type: 'percent', value: 20 },
    { label: '', type: 'none', value: 0 },
    { label: '+20', type: 'coins', value: 20 },
    { label: '', type: 'none', value: 0 },
  ],
  giftbox: [
    { label: '', type: 'service', value: 0 },
    { label: '', type: 'none', value: 0 },
    { label: '', type: 'none', value: 0 },
  ],
  scratch: [
    { label: '-10%', type: 'percent', value: 10 },
    { label: '', type: 'none', value: 0 },
  ],
};
const MULTI = (k?: GameKind) => k === 'wheel' || k === 'giftbox' || k === 'scratch';

function GameModal({ value, data, act, onClose }: { value: Partial<Game>; data: AdminData; act: Act; onClose: () => void }) {
  const { t, lang, ask } = usePrefs();
  const [f, setF] = useState<Partial<Game>>(() => ({
    ...value,
    prizes: value.prizes?.length ? value.prizes : value.kind ? DEFAULT_PRIZES[value.kind] ?? [] : [],
  }));
  const set = <K extends keyof Game>(k: K, v: Game[K] | null) => setF((x) => ({ ...x, [k]: v }));
  const services = data.services.filter((s) => s.is_active && (!f.branch_id || s.branch_id === f.branch_id));
  const elig = f.eligible_service_ids ?? [];
  const qs = f.questions ?? [];
  const prizes = f.prizes ?? [];
  const setPrize = (i: number, p: Partial<GamePrize>) => set('prizes', prizes.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const multi = MULTI(f.kind);
  const minRows = f.kind === 'wheel' ? 3 : f.kind === 'giftbox' ? 2 : 1;
  const answersOf = (q: { answer: number | number[] }) => (Array.isArray(q.answer) ? q.answer : [q.answer]);

  return (
    <Modal open onClose={onClose} title={<><Ico name="trophy" /> {t('gamesTitle')}</>} wide>
      <div className="space-y-4">
        {/* 1 · which game */}
        <div className="grid grid-cols-5 gap-1.5">
          {KINDS.map((k) => (
            <button
              key={k.id}
              onClick={() => setF((x) => ({ ...x, kind: k.id, prizes: x.prizes?.length && MULTI(x.kind) ? x.prizes : DEFAULT_PRIZES[k.id] ?? [] }))}
              className={cx('btn3d flex flex-col items-center gap-1 rounded-2xl px-1 py-2.5 text-[11px] font-black', f.kind === k.id ? 'btn3d-primary' : 'btn3d-soft')}
            >
              <Ico name={k.icon} size={20} /> {t(k.key)}
            </button>
          ))}
        </div>

        {/* 2 · basics */}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('name')}>
            <Input value={f.title ?? ''} onChange={(e) => set('title', e.target.value)} maxLength={80} />
          </Field>
          <Field label={t('branch')}>
            <Select value={f.branch_id ?? ''} onChange={(e) => set('branch_id', e.target.value || null)}>
              <option value="">{t('allBranches')}</option>
              {data.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('gameStart')}>
            <Input type="datetime-local" value={toLocalInput(f.starts_at ?? null)} onChange={(e) => set('starts_at', e.target.value ? new Date(e.target.value).toISOString() : null)} dir="ltr" />
          </Field>
          <Field label={f.kind === 'raffle' ? t('raffleDrawAt') : t('gameEnd')}>
            <Input type="datetime-local" value={toLocalInput(f.ends_at ?? null)} onChange={(e) => set('ends_at', e.target.value ? new Date(e.target.value).toISOString() : null)} dir="ltr" />
          </Field>
          <Field label={t('maxWinners')}>
            <Input type="number" min={0} value={f.max_winners ?? 0} onChange={(e) => set('max_winners', Number(e.target.value))} dir="ltr" />
          </Field>
          {f.kind !== 'raffle' && (
            <Field label={t('winChance')}>
              <Input type="number" min={0} max={100} value={f.win_chance ?? 0} onChange={(e) => set('win_chance', Number(e.target.value))} dir="ltr" />
            </Field>
          )}
        </div>

        {/* 3 · prizes */}
        <div className="rounded-2xl bg-zinc-100 p-3 dark:bg-zinc-800">
          <div className="mb-2 flex items-center gap-2 font-black">
            <Ico name="gift" />
            {f.kind === 'wheel' ? t('wheelSegments') : f.kind === 'giftbox' ? t('giftBoxes', { n: prizes.length }) : multi ? t('scratchPrizes') : t('prize')}
            {multi && (
              <Button size="sm" variant="soft" className="ms-auto" disabled={prizes.length >= 12} onClick={() => set('prizes', [...prizes, { label: '', type: 'none', value: 0 }])}>
                <Ico name="plus" />
              </Button>
            )}
          </div>
          {multi ? (
            <>
              <ul className="space-y-1.5">
                {prizes.map((p, i) => (
                  <li key={i} className="grid grid-cols-[1.6rem_1fr_8.5rem_4.5rem_auto] items-center gap-1.5">
                    <span className="num text-center text-xs font-black text-zinc-500">{i + 1}</span>
                    <Input value={p.label} placeholder={p.type === 'none' ? t('tryAgain') : t('rewardLabelPh')} onChange={(e) => setPrize(i, { label: e.target.value })} className="!py-1.5" />
                    <Select value={p.type} onChange={(e) => setPrize(i, { type: e.target.value as GamePrize['type'] })} className="!py-1.5 text-xs">
                      <option value="none">{f.kind === 'giftbox' ? t('emptyBox') : t('tryAgain')}</option>
                      {REWARDS.map((r) => (
                        <option key={r.id} value={r.id}>
                          {t(r.key)}
                        </option>
                      ))}
                    </Select>
                    {p.type !== 'none' ? (
                      // value: % for a discount, coins for coins, DH worth for a free service / item (accounting)
                      <Input
                        type="number"
                        min={0}
                        value={p.value}
                        onChange={(e) => setPrize(i, { value: Number(e.target.value) })}
                        className="!py-1.5"
                        dir="ltr"
                        placeholder={p.type === 'percent' ? '%' : p.type === 'coins' ? t('coins') : 'DH'}
                        title={p.type === 'service' || p.type === 'item' ? t('prizeWorthHint') : undefined}
                      />
                    ) : (
                      <span />
                    )}
                    <button className="px-1 text-red-600 disabled:opacity-30" disabled={prizes.length <= minRows} onClick={() => set('prizes', prizes.filter((_, j) => j !== i))} aria-label={t('delete')}>
                      <Ico name="x" />
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[11px] text-zinc-500">{f.kind === 'wheel' ? t('wheelHint') : f.kind === 'giftbox' ? t('giftBoxHint') : t('scratchHintAdmin')}</p>
              <p className="mt-1 text-[11px] font-bold text-amber-600 dark:text-amber-400">{t('prizeWorthHint')}</p>
            </>
          ) : (
            <div className="grid gap-2 sm:grid-cols-3">
              <Select value={f.reward_type} onChange={(e) => set('reward_type', e.target.value as RewardType)}>
                {REWARDS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {t(r.key)}
                  </option>
                ))}
              </Select>
              <Input
                type="number"
                min={0}
                value={f.reward_value ?? 0}
                onChange={(e) => set('reward_value', Number(e.target.value))}
                dir="ltr"
                placeholder={f.reward_type === 'percent' ? '%' : f.reward_type === 'coins' ? t('coins') : 'DH'}
                title={f.reward_type === 'service' || f.reward_type === 'item' ? t('prizeWorthHint') : undefined}
              />
              <Input value={f.reward_label ?? ''} onChange={(e) => set('reward_label', e.target.value)} maxLength={80} placeholder={t('rewardLabelPh')} />
            </div>
          )}
        </div>

        {/* 4 · qualified services */}
        <div>
          <div className="label">{t('eligibleServices')}</div>
          <div className="flex flex-wrap gap-1.5">
            {services.map((s) => (
              <button
                key={s.id}
                onClick={() => set('eligible_service_ids', elig.includes(s.id) ? elig.filter((x) => x !== s.id) : [...elig, s.id])}
                className={cx('btn3d rounded-full px-2.5 py-1 text-xs font-bold', elig.includes(s.id) ? 'btn3d-primary' : 'btn3d-soft')}
              >
                {lang === 'ar' ? s.name_ar : s.name_darja}
              </button>
            ))}
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">{t('eligibleHint')}</p>
        </div>

        {/* quiz questions: tick every correct answer */}
        {f.kind === 'quiz' && (
          <div className="space-y-2 rounded-2xl bg-zinc-100 p-3 dark:bg-zinc-800">
            <div className="flex items-center gap-2 font-black">
              <Ico name="question" /> {t('gameQuiz')}
              <Button size="sm" variant="soft" className="ms-auto" onClick={() => set('questions', [...qs, { q: '', options: ['', ''], answer: [0] }])}>
                <Ico name="plus" />
              </Button>
            </div>
            <p className="text-[11px] text-zinc-500">{t('quizAdminHint')}</p>
            {qs.map((q, i) => (
              <div key={i} className="space-y-1.5 rounded-xl bg-white p-2 dark:bg-zinc-900">
                <div className="flex gap-1.5">
                  <Input value={q.q} placeholder={`${i + 1}. ${t('question')}`} onChange={(e) => set('questions', qs.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))} />
                  <button className="px-2 text-red-600" onClick={() => set('questions', qs.filter((_, j) => j !== i))} aria-label={t('delete')}>
                    <Ico name="x" />
                  </button>
                </div>
                {q.options.map((o, oi) => {
                  const right = answersOf(q).includes(oi);
                  return (
                    <div key={oi} className="flex items-center gap-1.5">
                      <button
                        title={t('rightAnswer')}
                        onClick={() =>
                          set(
                            'questions',
                            qs.map((x, j) => (j === i ? { ...x, answer: right ? answersOf(x).filter((a) => a !== oi) : [...answersOf(x), oi] } : x)),
                          )
                        }
                        className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-2 transition', right ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-zinc-300 text-transparent dark:border-zinc-600')}
                      >
                        <Ico name="check" size={14} />
                      </button>
                      <Input value={o} placeholder={`${t('option')} ${oi + 1}`} onChange={(e) => set('questions', qs.map((x, j) => (j === i ? { ...x, options: x.options.map((y, k) => (k === oi ? e.target.value : y)) } : x)))} />
                    </div>
                  );
                })}
                {q.options.length < 6 && (
                  <button className="text-xs font-bold text-brand-600" onClick={() => set('questions', qs.map((x, j) => (j === i ? { ...x, options: [...x.options, ''] } : x)))}>
                    + {t('option')}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <Field label={`${t('description')} (${t('optional')})`}>
          <Textarea value={f.description ?? ''} onChange={(e) => set('description', e.target.value)} maxLength={300} />
        </Field>
        <div className="flex flex-wrap gap-4">
          <Toggle checked={f.is_active !== false} onChange={(v) => set('is_active', v)} label={t('active')} />
          <Toggle checked={f.show_countdown !== false} onChange={(v) => set('show_countdown', v)} label={t('showCountdown')} />
          <Toggle checked={f.require_phone !== false} onChange={(v) => set('require_phone', v)} label={t('requirePhone')} />
        </div>
        <div className="flex gap-2">
          <Button className="flex-1" disabled={!f.title} onClick={() => act({ type: 'upsert_game', ...f }).then(onClose).catch(() => null)}>
            {t('save')}
          </Button>
          {f.id && (
            <Button variant="danger" onClick={async () => (await ask({ message: t('confirmDelete'), danger: true, confirmLabel: t('delete') })) && act({ type: 'delete_game', id: f.id }).then(onClose).catch(() => null)}>
              <Ico name="trash" />
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

/* ============================================================== points store + coins */
export function StoreAdmin({ data, act }: { data: AdminData; act: Act }) {
  const { t, ask } = usePrefs();
  const names = nameMaps(data);
  const [edit, setEdit] = useState<Partial<StoreProduct> | null>(null);
  const [phone, setPhone] = useState('');
  const [delta, setDelta] = useState('');
  if (data.loyaltyReady === false) return <Card className="text-sm font-bold text-amber-700 dark:text-amber-300">{t('errMigration009')}</Card>;
  return (
    <div className="space-y-4">
      {/* products */}
      <Card className="space-y-3">
        <div className="flex items-center gap-2">
          <h3 className="flex flex-1 items-center gap-2 font-extrabold">
            <Icon3D name="bag" tone="amber" size="sm" /> {t('pointsStore')}
          </h3>
          <Button size="sm" onClick={() => setEdit({ is_active: true, points_price: 200, price_dh: 30 })}>
            <Ico name="plus" /> {t('newItem')}
          </Button>
        </div>
        <ul className="grid gap-2 sm:grid-cols-2">
          {(data.products ?? []).map((p) => (
            <li key={p.id}>
              <button onClick={() => setEdit(p)} className={cx('w-full rounded-2xl border-2 p-3 text-start transition hover:border-brand-500', p.is_active ? 'border-zinc-200 dark:border-zinc-800' : 'border-dashed opacity-50')}>
                <div className="flex items-center gap-2 font-black">
                  {p.name} <span className="num ms-auto text-brand-600 dark:text-brand-400">{p.points_price} {t('coins')}</span>
                </div>
                <div className="text-xs text-zinc-500">
                  {money(p.price_dh)} · {p.branch_id ? names.branch[p.branch_id] : t('allBranches')}
                </div>
              </button>
            </li>
          ))}
        </ul>
      </Card>

      {/* pending redemptions (scan the customer's QR, type its code, or tick it here) */}
      <Card className="space-y-2">
        <RedeemCodeEntry />
        <h3 className="flex items-center gap-2 font-extrabold">
          <Ico name="gift" /> {t('redemptionsPending')} <Badge tone="amber">{(data.redemptions ?? []).length}</Badge>
        </h3>
        {(data.redemptions ?? []).length === 0 && <p className="text-sm text-zinc-500">—</p>}
        <ul className="space-y-1.5">
          {(data.redemptions ?? []).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-zinc-100 p-2 text-sm dark:bg-zinc-800">
              <span className="font-black">{r.product?.name}</span>
              <Badge tone={r.free ? 'green' : 'amber'}>{r.free ? t('free') : `-${money(r.discount_dh)}`}</Badge>
              <span className="num text-xs" dir="ltr">
                {r.customer?.phone}
              </span>
              <span className="text-xs text-zinc-500">{r.customer?.name}</span>
              <span className="num text-xs text-zinc-500">
                {r.points_used} {t('coins')} · {fmtDateTime(r.created_at)}
              </span>
              <span className="ms-auto flex gap-1">
                <ActionButton className="btn3d btn3d-success rounded-lg px-2 py-1 text-xs font-bold" onClick={() => act({ type: 'redemption_status', id: r.id, status: 'done' })}>
                  <Ico name="check" size={12} /> {t('handedOver')}
                </ActionButton>
                <ActionButton
                  className="btn3d btn3d-soft rounded-lg px-2 py-1 text-xs font-bold text-red-600"
                  onClick={async () => (await ask({ message: t('refundConfirm'), danger: true, confirmLabel: t('reject') })) && act({ type: 'redemption_status', id: r.id, status: 'cancelled' })}
                >
                  <Ico name="x" size={12} />
                </ActionButton>
              </span>
            </li>
          ))}
        </ul>
      </Card>

      {/* paid-amount conflicts */}
      {(data.paidMismatches ?? []).length > 0 && (
        <Card className="space-y-2 border-amber-500/50">
          <h3 className="flex items-center gap-2 font-extrabold">
            <Ico name="warning" /> {t('paidConflicts')}
          </h3>
          <ul className="space-y-1.5">
            {(data.paidMismatches ?? []).map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-500/10 p-2 text-sm">
                <span className="font-black">{m.client_name}</span>
                <Badge>{names.barber[m.barber_id] ?? '—'}</Badge>
                <span className="num text-xs">
                  {t('customerSaid')}: {money(m.paid_claim ?? 0)}
                </span>
                {m.rating && <span className="text-xs text-amber-500">{'★'.repeat(m.rating)}</span>}
                <span className="ms-auto flex gap-1">
                  <ActionButton className="btn3d btn3d-success rounded-lg px-2 py-1 text-xs font-bold" onClick={() => act({ type: 'resolve_mismatch', id: m.id, award: true })}>
                    <Ico name="coin" size={12} /> {t('awardCoins')}
                  </ActionButton>
                  <ActionButton className="btn3d btn3d-soft rounded-lg px-2 py-1 text-xs font-bold" onClick={() => act({ type: 'resolve_mismatch', id: m.id, award: false })}>
                    {t('dismiss')}
                  </ActionButton>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* manual coins */}
      <Card className="space-y-2">
        <h3 className="flex items-center gap-2 font-extrabold">
          <Icon3D name="coin" tone="amber" size="sm" /> {t('adjustCoins')}
        </h3>
        <div className="grid grid-cols-[1fr_7rem_auto] gap-2">
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t('phone')} inputMode="tel" dir="ltr" />
          <Input type="number" value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="+50 / -20" dir="ltr" />
          <Button disabled={!phone || !Number(delta)} onClick={() => act({ type: 'adjust_coins', phone, delta: Number(delta) }).then(() => setDelta('')).catch(() => null)}>
            <Ico name="check" />
          </Button>
        </div>
      </Card>

      {edit && (
        <Modal open onClose={() => setEdit(null)} title={<><Ico name="bag" /> {t('pointsStore')}</>}>
          <div className="space-y-3">
            <Field label={t('name')}>
              <Input value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} maxLength={80} />
            </Field>
            <Field label={`${t('description')} (${t('optional')})`}>
              <Input value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} maxLength={300} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('price')}>
                <Input type="number" min={0} value={edit.price_dh ?? 0} onChange={(e) => setEdit({ ...edit, price_dh: Number(e.target.value) })} dir="ltr" />
              </Field>
              <Field label={t('pointsPrice')}>
                <Input type="number" min={1} value={edit.points_price ?? 1} onChange={(e) => setEdit({ ...edit, points_price: Number(e.target.value) })} dir="ltr" />
              </Field>
            </div>
            <Field label={t('branch')}>
              <Select value={edit.branch_id ?? ''} onChange={(e) => setEdit({ ...edit, branch_id: e.target.value || null })}>
                <option value="">{t('allBranches')}</option>
                {data.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Toggle checked={edit.is_active !== false} onChange={(v) => setEdit({ ...edit, is_active: v })} label={t('active')} />
            <div className="flex gap-2">
              <Button className="flex-1" disabled={!edit.name} onClick={() => act({ type: 'upsert_product', ...edit }).then(() => setEdit(null)).catch(() => null)}>
                {t('save')}
              </Button>
              {edit.id && (
                <Button variant="danger" onClick={async () => (await ask({ message: t('confirmDelete'), danger: true, confirmLabel: t('delete') })) && act({ type: 'delete_product', id: edit.id }).then(() => setEdit(null)).catch(() => null)}>
                  <Ico name="trash" />
                </Button>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
