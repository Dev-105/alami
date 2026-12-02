'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { TopBar } from '@/components/TopBar';
import { usePrefs } from '@/components/Providers';
import { Badge, Button, Card, Spinner } from '@/components/ui';
import { Ico, Icon3D } from '@/components/Icon';
import { apiGet, apiPost, ApiError } from '@/lib/api';
import { money } from '@/lib/format';
import { fmtDateTime } from '@/lib/time';

interface Redemption {
  code: string;
  status: 'pending' | 'done' | 'cancelled';
  points: number;
  discount: number;
  free: boolean;
  product: { name: string; price: number } | null;
  customer: { phone: string; name: string | null };
  created_at: string;
  done_at: string | null;
  confirmed_by: string | null;
  canConfirm: boolean;
}

/**
 * Scanned points-store QR (/r/<code>). The barber / owner sees what to hand over and
 * confirms it; confirming books the value as a loyalty expense (paid by the owner).
 */
export default function RedemptionScanPage() {
  const { code } = useParams<{ code: string }>();
  const { t, toast, errText } = usePrefs();
  const [r, setR] = useState<Redemption | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  // confirmed in THIS visit → success screen (the 404 'already used' is for later scans)
  const [justDone, setJustDone] = useState<number | null>(null);
  // a malformed code never reaches the server: straight to the 404 state
  const valid = /^[A-Za-z0-9]{6,14}$/.test(code ?? '');
  const load = useCallback(() => {
    if (!valid) return;
    apiGet<Redemption>(`/api/redeem/${code}`)
      .then(setR)
      .catch((e) => setErr(e));
  }, [code, valid]);
  useEffect(load, [load]);

  return (
    <>
      <TopBar title={t('redeemQrTitle')} />
      <main className="mx-auto max-w-md space-y-4 px-4 py-6">
        {/* clean 404: unknown / cancelled code, or already used */}
        {(!valid || (err && err.status === 404) || r?.status === 'cancelled') && <NotFound404 />}
        {r?.status === 'done' && justDone !== null && (
          <Card className="anim-pop space-y-3 py-8 text-center">
            <Icon3D name="check" tone="green" size="lg" />
            <div className="text-xl font-black">{t('handedOver')}</div>
            <div className="text-sm font-bold text-zinc-500">{r.product?.name}</div>
            {justDone > 0 && <p className="text-xs text-zinc-500">{t('loyaltyBooked', { a: money(justDone) })}</p>}
            <Link href="/" className="btn3d btn3d-soft inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold">
              <Ico name="home" /> {t('backHome')}
            </Link>
          </Card>
        )}
        {r?.status === 'done' && justDone === null && <NotFound404 used doneAt={r.done_at} product={r.product?.name} />}
        {err && err.status !== 404 && valid && <Card className="text-center font-bold text-red-600">{errText(err)}</Card>}
        {valid && !r && !err && <Spinner />}
        {r && r.status === 'pending' && (
          <Card className={r.status === 'pending' ? 'flame-card space-y-3 text-center' : 'space-y-3 text-center'}>
            <Icon3D name="gift" tone="amber" size="lg" />
            <div className="text-2xl font-black">{r.product?.name ?? '—'}</div>
            <div className="flex flex-wrap justify-center gap-1.5">
              <Badge tone={r.free ? 'green' : 'amber'}>{r.free ? t('free') : `-${money(r.discount)}`}</Badge>
              {r.product && !r.free && (
                <Badge>
                  {t('payRest')}: {money(Math.max(0, r.product.price - r.discount))}
                </Badge>
              )}
              <Badge tone="violet">
                {r.points} {t('coins')}
              </Badge>
            </div>
            <div className="text-sm text-zinc-500">
              {r.customer.name} <span className="num" dir="ltr">{r.customer.phone}</span> · {fmtDateTime(r.created_at)}
            </div>
            <div className="num font-mono font-black tracking-widest" dir="ltr">
              {r.code}
            </div>

            {r.canConfirm ? (
              <>
                <p className="text-xs text-zinc-500">{t('redeemConfirmHint')}</p>
                <Button
                  size="lg"
                  className="w-full"
                  onClick={async () => {
                    try {
                      const res = await apiPost<{ amount?: number }>(`/api/redeem/${code}`, {});
                      setJustDone(Number(res?.amount ?? 0));
                      toast(t('handedOver'));
                      load();
                      return true;
                    } catch (e) {
                      toast(errText(e), 'err');
                      return null;
                    }
                  }}
                >
                  <Ico name="check" /> {t('confirmHandover')}
                </Button>
              </>
            ) : (
              <div className="space-y-2">
                <p className="text-sm font-bold">{t('redeemStaffOnly')}</p>
                <div className="flex justify-center gap-2">
                  <Link href={`/barber/login`} className="btn3d btn3d-soft rounded-xl px-3 py-1.5 text-sm font-bold">
                    {t('barberSpace')}
                  </Link>
                  <Link href={`/admin/login?next=/r/${code}`} className="btn3d btn3d-soft rounded-xl px-3 py-1.5 text-sm font-bold">
                    {t('dashboard')}
                  </Link>
                </div>
              </div>
            )}
          </Card>
        )}
      </main>
    </>
  );
}

function NotFound404({ used, doneAt, product }: { used?: boolean; doneAt?: string | null; product?: string }) {
  const { t } = usePrefs();
  return (
    <Card className="anim-in space-y-3 py-8 text-center">
      <div className="num bg-gradient-to-b from-amber-300 to-orange-600 bg-clip-text text-7xl font-black text-transparent">404</div>
      <div className="text-xl font-black">{used ? t('alreadyUsed404') : t('notFound404')}</div>
      {used && product && <div className="text-sm font-bold text-zinc-500">{product}{doneAt ? ` · ${fmtDateTime(doneAt)}` : ''}</div>}
      <p className="mx-auto max-w-xs text-sm text-zinc-500">{used ? t('alreadyUsed404Hint') : t('notFound404Hint')}</p>
      <Link href="/" className="btn3d btn3d-soft inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold">
        <Ico name="home" /> {t('backHome')}
      </Link>
    </Card>
  );
}
