'use client';
import { useEffect, useState } from 'react';
import { usePrefs } from '@/components/Providers';
import { Button, Card, Field, Input, Toggle } from '@/components/ui';
import { Ico, Icon3D } from '@/components/Icon';
import { apiPost } from '@/lib/api';
import { money } from '@/lib/format';
import { playSound } from '@/lib/sounds';

export interface BonusRule {
  min_amount: number;
  max_amount: number;
  is_active: boolean;
}
export interface BonusPool {
  total_amount: number;
  distributed_amount: number;
}

/**
 * Owner-only hidden bonus pool for one barber: a daily random amount between min and max
 * spread randomly across that day's services and folded into the barber's payout.
 */
export function BonusCard({
  barberId,
  rule,
  pool,
  disabled,
  onChanged,
}: {
  barberId: string;
  rule: BonusRule | null;
  pool: BonusPool | null;
  disabled?: boolean;
  onChanged: () => void;
}) {
  const { t, toast, errText } = usePrefs();
  const [min, setMin] = useState('10');
  const [max, setMax] = useState('15');
  const [daily, setDaily] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (rule) {
      setMin(String(Number(rule.min_amount)));
      setMax(String(Number(rule.max_amount)));
      setDaily(rule.is_active);
    }
  }, [rule]);

  async function run(body: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    try {
      await apiPost('/api/admin/action', { barberId, ...body });
      toast(t('done'));
      if (body.type === 'add_bonus_today' || body.type === 'flush_bonus') void playSound('cash'); // money added
      onChanged();
    } catch (e) {
      toast(errText(e), 'err');
    } finally {
      setBusy(false);
    }
  }

  const total = Number(pool?.total_amount ?? 0);
  const given = Number(pool?.distributed_amount ?? 0);
  const valid = Number(min) >= 0 && Number(max) > 0 && Number(max) >= Number(min);

  return (
    <Card className="space-y-3 border-violet-500/40">
      <div className="flex items-center gap-3">
        <Icon3D name="gift" tone="violet" />
        <div className="flex-1">
          <div className="font-black">{t('bonusPool')}</div>
          <div className="text-xs text-zinc-500">{t('bonusPoolHint')}</div>
        </div>
      </div>

      {total > 0 && (
        <div>
          <div className="mb-1 text-xs font-bold text-zinc-500">{t('bonusToday', { d: money(given), t: money(total) })}</div>
          <div className="h-2.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
            <div className="h-full rounded-full bg-gradient-to-l from-violet-400 to-violet-600" style={{ width: `${Math.min(100, (given / total) * 100)}%` }} />
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label={t('bonusMin')}>
          <Input type="number" min={0} value={min} onChange={(e) => setMin(e.target.value)} dir="ltr" />
        </Field>
        <Field label={t('bonusMax')}>
          <Input type="number" min={0} value={max} onChange={(e) => setMax(e.target.value)} dir="ltr" />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Toggle
          checked={daily}
          onChange={(v) => {
            setDaily(v);
            return run({ type: 'set_bonus_rule', min: Number(min), max: Number(max), active: v });
          }}
          label={t('bonusDaily')}
        />
        <Button size="sm" variant="soft" className="ms-auto" disabled={busy || disabled || !valid} onClick={() => run({ type: 'add_bonus_today', min: Number(min), max: Number(max) })}>
          <Ico name="plus" /> {t('bonusAddToday')}
        </Button>
        {total > given && (
          <Button size="sm" variant="ghost" disabled={busy || disabled} onClick={() => run({ type: 'flush_bonus' })}>
            <Ico name="check" /> {t('bonusFlush')}
          </Button>
        )}
      </div>
    </Card>
  );
}
