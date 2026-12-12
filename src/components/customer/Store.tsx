'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { usePrefs } from '@/components/Providers';
import { Button, Modal } from '@/components/ui';
import { Ico } from '@/components/Icon';
import { apiGet, apiPost } from '@/lib/api';
import { money } from '@/lib/format';
import type { StoreProduct } from '@/lib/types';

/* --------------------------------------------------------------- persisted customer session */
/** The last ticket (with a phone) this device took – the key to the customer's coins. */
const WALLET_KEY = 'alami-wallet-ticket';
const WALLET_CACHE = 'alami-wallet-cache';
export const WALLET_EVENT = 'alami-wallet-changed';

export function rememberWalletTicket(code: string) {
  try {
    if (localStorage.getItem(WALLET_KEY) !== code) {
      localStorage.setItem(WALLET_KEY, code);
      sessionStorage.removeItem(WALLET_CACHE);
      window.dispatchEvent(new Event(WALLET_EVENT));
    }
  } catch {}
}
export function walletTicket(): string | null {
  try {
    return localStorage.getItem(WALLET_KEY);
  } catch {
    return null;
  }
}

export interface WalletData {
  ready: boolean;
  /** points system switched off by the owner */
  off?: boolean;
  hasPhone: boolean;
  coins: number | null;
  name?: string | null;
  products: StoreProduct[];
  redemptions: { code: string | null; status: string; points: number; discount: number; free: boolean; created_at: string; product: string }[];
}

/** Wallet of this device's customer; cached 60 s in the tab (no polling). */
export function useWallet() {
  const [code, setCode] = useState<string | null>(null);
  const [data, setData] = useState<WalletData | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const sync = () => {
      setCode(walletTicket());
      setTick((x) => x + 1);
    };
    sync();
    window.addEventListener(WALLET_EVENT, sync);
    return () => window.removeEventListener(WALLET_EVENT, sync);
  }, []);
  useEffect(() => {
    if (!code) return;
    try {
      const c = JSON.parse(sessionStorage.getItem(WALLET_CACHE) || 'null');
      if (c && c.code === code && Date.now() - c.at < 60_000) {
        setData(c.data);
        return;
      }
    } catch {}
    apiGet<WalletData>(`/api/public/wallet?ticket=${code}`)
      .then((d) => {
        setData(d);
        try {
          sessionStorage.setItem(WALLET_CACHE, JSON.stringify({ code, at: Date.now(), data: d }));
        } catch {}
      })
      .catch(() => setData(null));
  }, [code, tick]);
  const reload = () => {
    try {
      sessionStorage.removeItem(WALLET_CACHE);
    } catch {}
    window.dispatchEvent(new Event(WALLET_EVENT));
  };
  return { code, data, reload };
}

/* --------------------------------------------------------------- header pill */
/** Coins balance + "المتجر" link, shown in the customer header when a wallet exists. */
export function CoinsPill() {
  const { t } = usePrefs();
  const { data } = useWallet();
  if (!data?.hasPhone || data.coins === null) return null;
  return (
    <Link href="/store" className="btn3d btn3d-primary inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-black" title={t('pointsStore')}>
      <Ico name="coin" size={15} />
      <span className="num">{data.coins}</span>
      <span className="hidden border-s border-black/15 ps-1.5 sm:inline">{t('storeShort')}</span>
      <Ico name="bag" size={13} className="sm:hidden" />
    </Link>
  );
}

/* --------------------------------------------------------------- redeem + QR */
export interface RedeemResult {
  code: string | null;
  product: string;
  free: boolean;
  discount: number;
  balance: number;
}

/** Choose how many coins to use on a product → creates the redemption → QR. */
export function RedeemModal({ ticketCode, product, coins, onClose, onDone }: { ticketCode: string; product: StoreProduct; coins: number; onClose: () => void; onDone: (r: RedeemResult) => void }) {
  const { t, toast, errText } = usePrefs();
  const max = Math.min(coins, product.points_price);
  const [points, setPoints] = useState(max);
  const discount = points >= product.points_price ? Number(product.price_dh) : Math.round(((Number(product.price_dh) * points) / product.points_price) * 100) / 100;
  return (
    <Modal centered open onClose={onClose} title={<><Ico name="bag" /> {product.name}</>}>
      <div className="space-y-3">
        <input type="range" min={1} max={max} value={points} onChange={(e) => setPoints(Number(e.target.value))} className="w-full accent-amber-500" />
        <div className="flex justify-between text-sm font-bold">
          <span className="num">
            {points} {t('coins')}
          </span>
          <span className="num text-brand-600 dark:text-brand-400">{points >= product.points_price ? t('free') : `-${money(discount)}`}</span>
        </div>
        {points < product.points_price && (
          <p className="text-xs text-zinc-500">
            {t('payRest')}: <b className="num">{money(Math.max(0, Number(product.price_dh) - discount))}</b>
          </p>
        )}
        <p className="text-xs text-zinc-500">{t('redeemQrHint')}</p>
        <Button
          className="w-full"
          onClick={async () => {
            try {
              const r = await apiPost<RedeemResult>(`/api/public/tickets/${ticketCode}`, { action: 'redeem', productId: product.id, points });
              onDone({ ...r, product: r.product ?? product.name });
              return true;
            } catch (e) {
              toast(errText(e), 'err');
              return null;
            }
          }}
        >
          <Ico name="check" /> {t('confirm')}
        </Button>
      </div>
    </Modal>
  );
}

const siteBase = () => (process.env.NEXT_PUBLIC_SITE_URL || (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/+$/, '');
export const redemptionUrl = (code: string) => `${siteBase()}/r/${code}`;

/** Draw the QR + details on a canvas and download it as a PNG ("حفظ"). */
async function saveQrPng(code: string, title: string, lines: string[]) {
  const QR = await import('qrcode');
  const W = 720;
  const H = 1000;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2b2924');
  g.addColorStop(1, '#121110');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#d4a537';
  ctx.fillRect(0, 0, W, 14);
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fafafa';
  ctx.font = '800 54px "Segoe UI", Tahoma, sans-serif';
  ctx.fillText('النوبة · Alami', W / 2, 100);
  ctx.fillStyle = '#e3bd52';
  ctx.font = '800 40px "Segoe UI", Tahoma, sans-serif';
  ctx.fillText(title, W / 2, 170);
  const q = document.createElement('canvas');
  await QR.toCanvas(q, redemptionUrl(code), { width: 460, margin: 2, errorCorrectionLevel: 'M' });
  ctx.fillStyle = '#fff';
  ctx.fillRect((W - 500) / 2, 210, 500, 500);
  ctx.drawImage(q, (W - 460) / 2, 230, 460, 460);
  ctx.fillStyle = '#fafafa';
  ctx.font = '700 32px "Segoe UI", Tahoma, sans-serif';
  lines.forEach((l, i) => ctx.fillText(l, W / 2, 780 + i * 48));
  ctx.direction = 'ltr';
  ctx.font = '800 44px ui-monospace, Consolas, monospace';
  ctx.fillStyle = '#e3bd52';
  ctx.fillText(code, W / 2, 940);
  const a = document.createElement('a');
  a.href = c.toDataURL('image/png');
  a.download = `Alami_${code}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function RedemptionQrModal({ r, onClose }: { r: { code: string; product: string; free: boolean; discount: number }; onClose: () => void }) {
  const { t } = usePrefs();
  const value = r.free ? t('free') : `-${money(r.discount)}`;
  return (
    <Modal centered open onClose={onClose} title={<><Ico name="qr" /> {t('redeemQrTitle')}</>}>
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="text-lg font-black">{r.product}</div>
        <span className="reward-fire inline-flex items-center gap-1 rounded-full font-black text-white">
          <Ico name="gift" size={12} /> {value}
        </span>
        <div className="rounded-2xl bg-white p-3 shadow-inner">
          <QRCodeSVG value={redemptionUrl(r.code)} size={220} level="M" />
        </div>
        <div className="num font-mono text-lg font-black tracking-widest" dir="ltr">
          {r.code}
        </div>
        <p className="text-xs text-zinc-500">{t('redeemShowStaff')}</p>
        <div className="flex w-full gap-2">
          <Button className="flex-1" onClick={() => saveQrPng(r.code, r.product, [value, t('redeemShowStaff')]).then(() => true, () => null)}>
            <Ico name="download" /> {t('saveQr')}
          </Button>
          <Button variant="soft" onClick={onClose}>
            {t('close')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* --------------------------------------------------------------- staff: type a code */
/** Barber / owner: enter a redemption code by hand (when scanning isn't handy) → /r/<code>. */
export function RedeemCodeEntry() {
  const { t } = usePrefs();
  const [v, setV] = useState('');
  const clean = v.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (clean.length >= 6) window.location.href = `/r/${clean}`;
      }}
      className="flex items-center gap-2"
    >
      <Ico name="qr" size={18} className="shrink-0 text-brand-600" />
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        placeholder={t('redeemCodePh')}
        className="input !py-2 font-mono uppercase"
        dir="ltr"
        maxLength={14}
      />
      <Button type="submit" size="sm" disabled={clean.length < 6}>
        <Ico name="check" />
      </Button>
    </form>
  );
}
