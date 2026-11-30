'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { TopBar } from '@/components/TopBar';
import { usePrefs } from '@/components/Providers';
import { NetworkBanner } from '@/components/NetworkBanner';
import { Badge, Button, Card, Field, Input, Modal, Spinner, Stat, Tabs } from '@/components/ui';
import { useLiveData } from '@/lib/hooks';
import { alamiConfig } from '@/config/alami.config';
import { RefreshButton } from '@/components/RefreshButton';
import { apiPost } from '@/lib/api';
import { fmtTime } from '@/lib/time';
import { cx, money, sum } from '@/lib/format';
import type { Barber, ShopExpense, Transaction, WalletAdjustment } from '@/lib/types';
import { Ico, Icon3D } from '@/components/Icon';
import { BonusCard, type BonusPool, type BonusRule } from '@/components/admin/BonusCard';
import { ActionButton } from '@/components/ui';
import { leaveWallet } from '@/lib/walletNav';
import { DeviceLockGate } from '@/components/DeviceLock';
import { playSound, useStaffSounds } from '@/lib/sounds';

interface WalletData {
  date: string;
  which: 'today' | 'yesterday';
  barber: Barber & { branch: { name: string } | null };
  transactions: Transaction[];
  ledger: WalletAdjustment[];
  expenses: ShopExpense[];
  bonusRule: BonusRule | null;
  bonusPool: BonusPool | null;
  siblings?: { id: string; display_name: string; chair_number: number; barber_qr_code: string; wallet_balance: number }[];
}

type Mode = 'full_payout' | 'partial_payout' | 'deduction' | 'rollover_save' | 'rollover_release' | 'bonus';

/** Owner scans a barber's QR → lands here: wallet + quick settlement. */
function WalletSkeleton() {
  return (
    <div aria-busy="true" className="space-y-4">
      <div className="card flex flex-col items-center gap-3">
        <div className="shimmer h-4 w-40 rounded-md" />
        <div className="shimmer h-14 w-14 rounded-2xl" />
        <div className="shimmer h-12 w-48 rounded-xl" />
        <div className="shimmer h-4 w-24 rounded-md" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div className="shimmer h-16 rounded-xl" />
        <div className="shimmer h-16 rounded-xl" />
        <div className="shimmer h-16 rounded-xl" />
      </div>
      <div className="shimmer h-40 rounded-2xl" />
    </div>
  );
}

export default function BarberWalletPage() {
  const { qr } = useParams<{ qr: string }>();
  const router = useRouter();
  const { t, errText, toast } = usePrefs();
  const [day, setDay] = useState<'today' | 'yesterday'>('today');
  const live = useLiveData<WalletData>(`/api/admin/barber/${qr}?day=${day}`, {
    snapshotKey: `wallet-${qr}-${day}`,
    cooldownSec: alamiConfig.timing.ownerLockSeconds,
    manualOnly: true,
  });
  const [mode, setMode] = useState<Mode | null>(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const d = live.data;
  useStaffSounds(); // owner screen: preload + cache sounds
  // keep the barber switcher visible while another wallet loads
  const [sibs, setSibs] = useState<NonNullable<WalletData['siblings']>>([]);
  useEffect(() => {
    if (d?.siblings?.length) setSibs(d.siblings);
  }, [d?.siblings]);

  useEffect(() => {
    if (live.error?.code === 'UNAUTHORIZED') router.replace(`/admin/login?next=/admin/barber/${qr}`);
  }, [live.error, router, qr]);

  function openMode(m: Mode) {
    setMode(m);
    setAmount('');
    setReason('');
  }

  async function submit() {
    if (!d || !mode) return;
    setBusy(true);
    try {
      await apiPost('/api/admin/action', {
        type: 'wallet_adjust',
        barberId: d.barber.id,
        walletType: mode,
        amount: Number(amount),
        reason,
      });
      toast(t('done'));
      // owner hands / adds money → cash; ناقص (deduction) → discount; moving to savings → silent
      if (mode !== 'rollover_save') void playSound(mode === 'deduction' ? 'discount' : 'cash');
      setMode(null);
      live.reload();
    } catch (e) {
      toast(errText(e), 'err');
    } finally {
      setBusy(false);
    }
  }

  const b = d?.barber;
  // only show data that belongs to the wallet in the URL (never the previous barber's)
  const ready = !!d && d.barber.barber_qr_code === qr;
  const neg = (b?.wallet_balance ?? 0) < 0;
  const titles: Record<Mode, string> = {
    full_payout: t('fullWithdrawal'),
    partial_payout: t('customAmount'),
    deduction: t('deduction'),
    rollover_save: t('saveRollover'),
    rollover_release: t('releaseSavings'),
    bonus: t('bonus'),
  };

  return (
    <>
      <DeviceLockGate
        scope="owner"
        onFallback={async () => {
          await apiPost('/api/admin/login', { logout: true }).catch(() => {});
          router.replace(`/admin/login?next=/admin/barber/${qr}`);
        }}
      />
      <TopBar title={t('wallet')} lockScope="owner">
        {/* Back to the exact dashboard screen it was opened from (no loops, no full reload) */}
        <ActionButton
          onClick={() => leaveWallet(router)}
          className="btn3d btn3d-soft inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-bold"
        >
          <Ico name="back" size={14} /> {t('backToBarbers')}
        </ActionButton>
      </TopBar>
      <main className="mx-auto max-w-xl space-y-4 px-4 py-4">
        <NetworkBanner variant="staff" offline={live.offline} fromCache={live.fromCache} onRetry={live.refresh} cooldownLeft={live.cooldownLeft} />
        {/* Quick switch between barbers' wallets: in-place (replace) so back still returns to the dashboard */}
        <div className="flex items-center gap-2">
          <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1">
            {sibs.map((s) => {
              const current = s.barber_qr_code === qr;
              return (
                <Link
                  key={s.id}
                  href={`/admin/barber/${s.barber_qr_code}`}
                  replace
                  aria-current={current ? 'page' : undefined}
                  onClick={(e) => current && e.preventDefault()}
                  className={cx(
                    'btn3d inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold',
                    current ? 'btn3d-primary' : 'btn3d-soft',
                  )}
                >
                  {s.display_name}
                  <span className={cx('num', Number(s.wallet_balance) < 0 ? 'text-red-600' : 'opacity-70', current && 'text-current')}>
                    {money(s.wallet_balance)}
                  </span>
                </Link>
              );
            })}
          </div>
          <RefreshButton onClick={live.refresh} left={live.cooldownLeft} small />
        </div>
        {/* Loading another barber: wallet-shaped shimmer (the barber chips above stay usable) */}
        {!ready && (live.error && !live.loading && live.error.code !== 'UNAUTHORIZED' ? <Card className="text-red-600">{errText(live.error)}</Card> : <WalletSkeleton />)}

        {ready && d && b && (
          <>
            <Card className="text-center">
              <div className="text-sm text-zinc-500">
                {b.branch?.name} · {t('chair', { n: b.chair_number })} · {b.commission_rate}%
              </div>
              <div className="flex items-center justify-center gap-3 text-3xl font-black"><Icon3D name="barber" size="lg" />{b.display_name}</div>
              <div className={cx('num mt-3 text-5xl font-black', neg ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400')}>
                {money(b.wallet_balance)}
              </div>
              <div className="text-sm font-bold text-zinc-500">
                {t('balance')} {neg && <Badge tone="red">{t('negativeBalance')}</Badge>}
              </div>
              {neg && <p className="mt-1 text-xs text-red-500"><Ico name="regenerate" /> {t('debtRecovering')}</p>}
              <div className="mt-2 text-sm">
                <Ico name="piggy" /> {t('savings')}: <b className="num">{money(b.saved_rollover_balance)}</b>
              </div>
            </Card>

            <div className="text-center text-xs font-bold uppercase text-zinc-500">{t('quickSettle')}</div>
            <div className="grid grid-cols-3 gap-2">
              <Button variant="success" size="lg" className="flex-col !gap-0 text-sm" onClick={() => openMode('full_payout')} disabled={live.offline || b.wallet_balance <= 0}>
                <Icon3D name="cash" tone="green" size="sm" />
                {t('fullWithdrawal')}
              </Button>
              <Button size="lg" className="flex-col !gap-0 text-sm" onClick={() => openMode('partial_payout')} disabled={live.offline}>
                <Icon3D name="write" tone="amber" size="sm" />
                {t('customAmount')}
              </Button>
              <Button variant="danger" size="lg" className="flex-col !gap-0 text-sm" onClick={() => openMode('deduction')} disabled={live.offline}>
                <Icon3D name="minus" tone="red" size="sm" />
                {t('deduction')}
              </Button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Button variant="soft" size="sm" onClick={() => openMode('rollover_save')} disabled={live.offline}>
                <Ico name="piggy" /> {t('saveRollover')}
              </Button>
              <Button variant="soft" size="sm" onClick={() => openMode('rollover_release')} disabled={live.offline}>
                <Ico name="back" /> {t('releaseSavings')}
              </Button>
              <Button variant="soft" size="sm" onClick={() => openMode('bonus')} disabled={live.offline}>
                <Ico name="gift" /> {t('bonus')}
              </Button>
            </div>

            {day === 'today' && (
              <BonusCard barberId={b.id} rule={d.bonusRule} pool={d.bonusPool} disabled={live.offline} onChanged={live.reload} />
            )}

            <Tabs
              value={day}
              onChange={setDay}
              tabs={[
                { id: 'today', label: <><Ico name="calendar" /> {t('today')}</> },
                { id: 'yesterday', label: <><Ico name="history" /> {t('yesterday')}</> },
              ]}
            />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label={t('services_count', { n: '' }).trim()} value={d.transactions.length} />
              <Stat label={t('revenue')} value={money(sum(d.transactions, (x) => x.final_price))} />
              <Stat label={t('commission')} value={money(sum(d.transactions, (x) => x.commission_amount))} tone="amber" />
              <Stat label={t('bonus_short')} value={money(sum(d.transactions, (x) => x.bonus_amount ?? 0))} />
            </div>

            <Card>
              <h3 className="mb-2 font-extrabold">{t('reportOf', { d: d.date })}</h3>
              {d.transactions.length === 0 && <p className="text-sm text-zinc-500">—</p>}
              <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
                {d.transactions.map((x) => (
                  <li key={x.id} className="flex items-center gap-2 py-2">
                    <span className="num text-xs text-zinc-500">{fmtTime(x.created_at)}</span>
                    <span className="flex-1 truncate">
                      {x.client_name} · {x.description}
                      {x.discrepancy_type !== 'none' && (
                        <Badge tone={x.discrepancy_type === 'decrease' ? 'red' : 'blue'} className="ms-1">
                          {x.discrepancy_type === 'decrease' ? '↓' : '↑'} {x.discrepancy_reason}
                        </Badge>
                      )}
                    </span>
                    <span className="num font-bold">{money(x.final_price)}</span>
                    <span className="num text-xs text-brand-600 dark:text-brand-400">
                      +{money(x.commission_amount)}
                      {Number(x.bonus_amount) > 0 && <span className="text-violet-500"> +{money(x.bonus_amount)}</span>}
                    </span>
                  </li>
                ))}
              </ul>
              {d.expenses.length > 0 && (
                <div className="mt-3 border-t border-zinc-200 pt-2 text-sm dark:border-zinc-800">
                  <Ico name="cart" /> {d.expenses.map((e) => `${e.description} (${money(e.amount)})`).join(' · ')}
                </div>
              )}
            </Card>

            <Card>
              <h3 className="mb-2 font-extrabold"><Ico name="ledger" /> {t('ledger')}</h3>
              <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
                {d.ledger.map((x) => (
                  <li key={x.id} className="flex items-center gap-2 py-1.5">
                    <span className="num text-xs text-zinc-500">{x.business_date}</span>
                    <span className="flex-1 truncate">
                      {x.type} {x.reason && `· ${x.reason}`}
                    </span>
                    <span className={cx('num font-bold', x.amount < 0 ? 'text-red-600' : 'text-emerald-600')}>{money(x.amount)}</span>
                    <span className="num w-20 text-end text-xs text-zinc-500">{money(x.balance_after)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </>
        )}
      </main>

      <Modal open={!!mode} onClose={() => setMode(null)} title={mode ? titles[mode] : ''}>
        {mode && b && (
          <div className="space-y-3">
            {mode === 'full_payout' ? (
              <p className="text-center text-lg">
                <Ico name="cash" size={28} className="text-emerald-500" /> <b className="num text-3xl">{money(Math.max(0, b.wallet_balance))}</b>
              </p>
            ) : (
              <Field label={t('amount')}>
                <Input type="number" inputMode="decimal" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus dir="ltr" className="text-2xl font-black" />
              </Field>
            )}
            {mode === 'partial_payout' && Number(amount) > b.wallet_balance && (
              <p className="text-sm font-semibold text-amber-600"><Ico name="warning" /> {t('exceedsBalanceWarn')}</p>
            )}
            {(mode === 'deduction' || mode === 'partial_payout' || mode === 'bonus') && (
              <Field label={mode === 'deduction' ? `${t('reason')} – ${t('deductionHint')}` : `${t('note')} (${t('optional')})`}>
                <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
              </Field>
            )}
            <Button
              className="w-full"
              size="lg"
              variant={mode === 'deduction' ? 'danger' : 'primary'}
              disabled={busy || (mode !== 'full_payout' && !(Number(amount) > 0)) || (mode === 'deduction' && !reason.trim())}
              onClick={submit}
            >
              {t('confirm')}
            </Button>
          </div>
        )}
      </Modal>
    </>
  );
}
