'use client';
import Link from 'next/link';
import { useState } from 'react';
import { TopBar } from '@/components/TopBar';
import { usePrefs } from '@/components/Providers';
import { Badge, Button, Card, Spinner } from '@/components/ui';
import { Ico, Icon3D } from '@/components/Icon';
import { cx, money } from '@/lib/format';
import { fmtDateTime } from '@/lib/time';
import { CoinsPill, RedeemModal, RedemptionQrModal, useWallet } from '@/components/customer/Store';
import type { StoreProduct } from '@/lib/types';

/** Customer points store (متجر النقاط): balance, products, my redemptions with their QR codes. */
export default function StorePage() {
  const { t } = usePrefs();
  const { code, data, reload } = useWallet();
  const [redeem, setRedeem] = useState<StoreProduct | null>(null);
  const [qr, setQr] = useState<{ code: string; product: string; free: boolean; discount: number } | null>(null);
  const coins = data?.coins ?? 0;

  return (
    <>
      <TopBar title={t('pointsStore')}>
        <CoinsPill />
      </TopBar>
      <main className="mx-auto max-w-3xl space-y-4 px-4 pb-24 pt-5">
        {!code ? (
          <Card className="space-y-3 text-center">
            <Icon3D name="coin" tone="amber" size="lg" />
            <p className="font-bold">{t('storeNoWallet')}</p>
            <Link href="/" className="btn3d btn3d-primary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-black">
              <Ico name="ticket" /> {t('takeTicket')}
            </Link>
          </Card>
        ) : !data ? (
          <Spinner />
        ) : data.off ? (
          <Card className="text-center text-lg font-bold">{t('storeOff')}</Card>
        ) : !data.hasPhone ? (
          <Card className="text-center font-bold">{t('storeNeedsPhone')}</Card>
        ) : (
          <>
            {/* balance */}
            <Card className="anim-in flex items-center gap-4">
              <Icon3D name="coin" tone="amber" size="lg" />
              <div className="flex-1">
                <div className="text-xs font-bold text-zinc-500">{t('myCoins')}</div>
                <div className="num text-4xl font-black text-brand-600 dark:text-brand-400">{coins}</div>
              </div>
            </Card>

            {/* products */}
            <section className="space-y-2">
              <h2 className="flex items-center gap-2 text-lg font-extrabold">
                <Icon3D name="bag" tone="amber" size="sm" /> {t('pointsStore')}
              </h2>
              {data.products.length === 0 && <Card className="text-sm text-zinc-500">{t('storeEmpty')}</Card>}
              <ul className="grid gap-3 sm:grid-cols-2">
                {data.products.map((p) => {
                  const pct = Math.min(100, Math.round((coins / p.points_price) * 100));
                  return (
                    <li key={p.id} className="card anim-in">
                      <div className="flex items-center gap-2">
                        <span className="flex-1 text-lg font-black">{p.name}</span>
                        <span className="num text-sm text-zinc-500">{money(p.price_dh)}</span>
                      </div>
                      {p.description && <p className="text-xs text-zinc-500">{p.description}</p>}
                      <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                        <div className="h-full rounded-full bg-gradient-to-l from-amber-400 to-amber-600 transition-all duration-700" style={{ width: `${pct}%` }} />
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                        <span className="num font-bold">
                          {Math.min(coins, p.points_price)} / {p.points_price} {t('coins')}
                        </span>
                        <Button size="sm" variant={coins >= p.points_price ? 'primary' : 'soft'} disabled={coins <= 0} onClick={() => setRedeem(p)}>
                          {coins >= p.points_price ? t('getFree') : t('useCoins')}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* my redemptions */}
            {data.redemptions.length > 0 && (
              <section className="space-y-2">
                <h2 className="flex items-center gap-2 text-lg font-extrabold">
                  <Ico name="qr" /> {t('myRedemptions')}
                </h2>
                <ul className="space-y-2">
                  {data.redemptions.map((r, i) => (
                    <li key={r.code ?? i} className={cx('card flex flex-wrap items-center gap-2', r.status !== 'pending' && 'opacity-60')}>
                      <span className="font-black">{r.product}</span>
                      <Badge tone={r.free ? 'green' : 'amber'}>{r.free ? t('free') : `-${money(r.discount)}`}</Badge>
                      <Badge tone={r.status === 'done' ? 'green' : r.status === 'cancelled' ? 'red' : 'violet'}>
                        {r.status === 'done' ? t('handedOver') : r.status === 'cancelled' ? t('cancelled') : t('pending')}
                      </Badge>
                      <span className="num text-xs text-zinc-500">{fmtDateTime(r.created_at)}</span>
                      {r.status === 'pending' && r.code && (
                        <Button size="sm" className="ms-auto" onClick={() => setQr({ code: r.code!, product: r.product, free: r.free, discount: r.discount })}>
                          <Ico name="qr" /> QR
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </main>

      {redeem && code && (
        <RedeemModal
          ticketCode={code}
          product={redeem}
          coins={coins}
          onClose={() => setRedeem(null)}
          onDone={(r) => {
            setRedeem(null);
            if (r.code) setQr({ code: r.code, product: r.product, free: r.free, discount: r.discount });
            reload();
          }}
        />
      )}
      {qr && <RedemptionQrModal r={qr} onClose={() => setQr(null)} />}
    </>
  );
}
