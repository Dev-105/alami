'use client';
import { useState } from 'react';
import { usePrefs } from '@/components/Providers';
import { ActionButton, Badge, Button, Card, Field, Input } from '@/components/ui';
import { Ico, Icon3D } from '@/components/Icon';
import { cx, money } from '@/lib/format';
import type { Act, AdminData } from './shared';

/**
 * Rewards (the hidden bonus) for the barbers, at the top of the owner's barbers section:
 * pick one or several barbers, a min and a max, then apply it every day, add it for today
 * only, or remove it. Each barber's current rule and today's pool are listed below.
 */
export function RewardsPanel({ data, act }: { data: AdminData; act: Act }) {
  const { t, ask } = usePrefs();
  const barbers = data.barbers.filter((b) => b.is_active);
  const [picked, setPicked] = useState<string[]>([]);
  const [min, setMin] = useState('10');
  const [max, setMax] = useState('15');
  const rules = Object.fromEntries((data.bonusRules ?? []).map((r) => [r.barber_id, r]));
  const pools = Object.fromEntries((data.bonusPools ?? []).map((p) => [p.barber_id, p]));
  const all = picked.length === barbers.length && barbers.length > 0;
  const lo = Math.max(0, Number(min) || 0);
  const hi = Math.max(lo, Number(max) || 0);
  const valid = picked.length > 0 && hi > 0;

  const forEach = async (body: (id: string) => Record<string, unknown>) => {
    for (const id of picked) await act(body(id));
    return true;
  };

  return (
    <Card className="space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-extrabold">
        <Icon3D name="gift" tone="amber" size="sm" /> {t('rewardsTitle')}
      </h2>
      <p className="text-xs text-zinc-500">{t('rewardsHint')}</p>

      {/* who gets it */}
      <div className="flex flex-wrap gap-1.5">
        <button
          onClick={() => setPicked(all ? [] : barbers.map((b) => b.id))}
          className={cx('btn3d rounded-full px-3 py-1.5 text-xs font-black', all ? 'btn3d-primary' : 'btn3d-soft')}
        >
          {t('allBarbers')}
        </button>
        {barbers.map((b) => {
          const on = picked.includes(b.id);
          return (
            <button
              key={b.id}
              onClick={() => setPicked((p) => (on ? p.filter((x) => x !== b.id) : [...p, b.id]))}
              className={cx('btn3d rounded-full px-3 py-1.5 text-xs font-bold', on ? 'btn3d-primary' : 'btn3d-soft')}
            >
              {b.display_name}
            </button>
          );
        })}
      </div>

      {/* how much */}
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('bonusMin')}>
          <Input type="number" min={0} value={min} onChange={(e) => setMin(e.target.value)} dir="ltr" />
        </Field>
        <Field label={t('bonusMax')}>
          <Input type="number" min={0} value={max} onChange={(e) => setMax(e.target.value)} dir="ltr" />
        </Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={!valid} onClick={() => forEach((id) => ({ type: 'set_bonus_rule', barberId: id, min: lo, max: hi, active: true }))}>
          <Ico name="calendar" /> {t('rewardDaily')}
        </Button>
        <Button variant="soft" disabled={!valid} onClick={() => forEach((id) => ({ type: 'add_bonus_today', barberId: id, min: lo, max: hi }))}>
          <Ico name="plus" /> {t('bonusAddToday')}
        </Button>
        <Button
          variant="ghost"
          className="text-red-600"
          disabled={!picked.length}
          onClick={async () => (await ask({ message: t('rewardRemoveConfirm', { n: picked.length }), danger: true, confirmLabel: t('rewardRemove') })) && forEach((id) => ({ type: 'set_bonus_rule', barberId: id, min: 0, max: 0, active: false }))}
        >
          <Ico name="x" /> {t('rewardRemove')}
        </Button>
      </div>

      {/* current state per barber */}
      <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
        {barbers.map((b) => {
          const r = rules[b.id];
          const p = pools[b.id];
          const active = !!r?.is_active && Number(r.max_amount) > 0;
          return (
            <li key={b.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="flex-1 font-bold">{b.display_name}</span>
              {active ? (
                <Badge tone="amber">
                  <Ico name="calendar" size={11} /> <span className="num">{money(r.min_amount)} – {money(r.max_amount)}</span>
                </Badge>
              ) : (
                <Badge>{t('rewardNone')}</Badge>
              )}
              {p && Number(p.total_amount) > 0 && (
                <Badge tone="green">
                  {t('rewardToday')}: <span className="num">{money(p.distributed_amount)} / {money(p.total_amount)}</span>
                </Badge>
              )}
              {active && (
                <ActionButton
                  iconOnly
                  className="text-red-600"
                  title={t('rewardRemove')}
                  onClick={async () => (await ask({ message: `${b.display_name} — ${t('rewardRemove')}?`, danger: true, confirmLabel: t('rewardRemove') })) && act({ type: 'set_bonus_rule', barberId: b.id, min: 0, max: 0, active: false })}
                >
                  <Ico name="x" size={13} />
                </ActionButton>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
