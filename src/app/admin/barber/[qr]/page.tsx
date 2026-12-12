'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { TopBar } from '@/components/TopBar';
import { usePrefs } from '@/components/Providers';
import { NetworkBanner } from '@/components/NetworkBanner';
import { ActionButton, Badge, Card, Fold, Spinner, Tabs } from '@/components/ui';
import { useLiveData } from '@/lib/hooks';
import { RefreshButton } from '@/components/RefreshButton';
import { apiPost } from '@/lib/api';
import { fmtTime } from '@/lib/time';
import { cx, money, sum } from '@/lib/format';
import type { Barber, ShopExpense, Transaction } from '@/lib/types';
import { Ico, Icon3D } from '@/components/Icon';
import { leaveWallet } from '@/lib/walletNav';
import { DeviceLockGate } from '@/components/DeviceLock';

interface WorkData {
  date: string;
  which: 'today' | 'yesterday';
  barber: Barber & { branch: { name: string } | null };
  transactions: Transaction[];
  expenses: ShopExpense[];
  siblings?: { id: string; display_name: string; barber_qr_code: string }[];
}

/** One barber's work, today or yesterday. Read only: his money is handled in the Bank. */
export default function BarberWorkPage() {
  const { qr } = useParams<{ qr: string }>();
  const router = useRouter();
  const { t, errText } = usePrefs();
  const [day, setDay] = useState<'today' | 'yesterday'>('today');
  const live = useLiveData<WorkData>(`/api/admin/barber/${qr}?day=${day}`, { snapshotKey: `wallet-${qr}-${day}` });
  const d = live.data;
  // keep the barber switcher visible while another barber loads
  const [sibs, setSibs] = useState<NonNullable<WorkData['siblings']>>([]);
  useEffect(() => {
    if (d?.siblings?.length) setSibs(d.siblings);
  }, [d?.siblings]);
  useEffect(() => {
    if (live.error?.code === 'UNAUTHORIZED') router.replace(`/admin/login?next=/admin/barber/${qr}`);
  }, [live.error, router, qr]);

  const b = d?.barber;
  const ready = !!d && d.barber.barber_qr_code === qr && d.which === day; // never another barber's / day's numbers

  return (
    <>
      <DeviceLockGate
        scope="owner"
        onFallback={async () => {
          await apiPost('/api/admin/login', { logout: true }).catch(() => {});
          router.replace(`/admin/login?next=/admin/barber/${qr}`);
        }}
      />
      <TopBar title={t('barberWork')} lockScope="owner">
        <ActionButton onClick={() => leaveWallet(router)} className="btn3d btn3d-soft inline-flex h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-bold">
          <Ico name="back" size={16} /> {t('backToBarbers')}
        </ActionButton>
      </TopBar>
      <main className="mx-auto max-w-xl space-y-4 px-4 py-4">
        <NetworkBanner variant="staff" offline={live.offline} fromCache={live.fromCache} onRetry={live.refresh} />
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
                  className={cx('btn3d inline-flex min-h-11 shrink-0 items-center rounded-xl px-4 text-base font-bold', current ? 'btn3d-primary' : 'btn3d-soft')}
                >
                  {s.display_name}
                </Link>
              );
            })}
          </div>
          <RefreshButton onClick={live.refresh} since={live.fetchedAt} small />
        </div>
        <Tabs
          value={day}
          onChange={setDay}
          tabs={[
            { id: 'today', label: t('today') },
            { id: 'yesterday', label: t('yesterday') },
          ]}
        />

        {!ready && (live.error && !live.loading && live.error.code !== 'UNAUTHORIZED' ? <Card className="text-red-600">{errText(live.error)}</Card> : <Spinner />)}
        {ready && d && b && (
          <>
            <Card className="space-y-4 text-center">
              <div className="flex items-center justify-center gap-3 text-2xl font-black">
                <Icon3D name="barber" /> {b.display_name}
              </div>
              <div>
                <div className="text-base font-bold text-zinc-500">{t('heEarned')}</div>
                <div className="num text-5xl font-black text-emerald-700 dark:text-emerald-400">{money(sum(d.transactions, (x) => Number(x.commission_amount) + Number(x.bonus_amount ?? 0)))}</div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-2xl bg-zinc-100 p-3 dark:bg-zinc-800">
                  <div className="text-sm text-zinc-500">{t('customersDone')}</div>
                  <div className="num text-2xl font-black">{d.transactions.length}</div>
                </div>
                <div className="rounded-2xl bg-zinc-100 p-3 dark:bg-zinc-800">
                  <div className="text-sm text-zinc-500">{t('moneyIn')}</div>
                  <div className="num text-2xl font-black">{money(sum(d.transactions, (x) => x.final_price))}</div>
                </div>
              </div>
            </Card>

            <Card>
              <h2 className="mb-1 text-lg font-extrabold">{t('workList')}</h2>
              {d.transactions.length === 0 && <p className="py-4 text-center text-zinc-500">{t('nothingYet')}</p>}
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {d.transactions.map((x) => (
                  <li key={x.id} className="flex items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-bold">{x.client_name || '—'}</div>
                      <div className="text-sm text-zinc-500">
                        <span className="num">{fmtTime(x.created_at)}</span> · {x.description}
                      </div>
                      {x.discrepancy_type !== 'none' && (
                        <Badge tone={x.discrepancy_type === 'decrease' ? 'red' : 'blue'} className="mt-1">
                          {x.discrepancy_type === 'decrease' ? '↓' : '↑'} {x.discrepancy_reason}
                        </Badge>
                      )}
                    </div>
                    <div className="num text-lg font-black">{money(x.final_price)}</div>
                  </li>
                ))}
              </ul>
            </Card>

            {d.expenses.length > 0 && (
              <Fold icon="cart" title={t('expenses')} note={money(sum(d.expenses, (e) => e.amount))}>
                <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {d.expenses.map((e) => (
                    <li key={e.id} className="flex items-center justify-between gap-3 py-2.5">
                      <span className="font-bold">{e.description}</span>
                      <span className="num font-black">{money(e.amount)}</span>
                    </li>
                  ))}
                </ul>
              </Fold>
            )}
          </>
        )}
      </main>
    </>
  );
}
