'use client';
import { useState } from 'react';
import { usePrefs } from './Providers';
import { ActionButton, Badge, Button, Card, Field, Input, Modal, Select } from './ui';
import { Ico, Icon3D } from './Icon';
import { cx, money, sum } from '@/lib/format';
import { fmtDateTime } from '@/lib/time';
import { WhatsAppButton } from './barber/Extras';

/* ====================================================================== credit ("نوار") */
export interface CreditItem {
  id: string;
  barber_id?: string;
  client_name: string | null;
  credit_phone: string | null;
  final_price: number;
  description: string | null;
  business_date: string;
  created_at: string;
}

/**
 * Open credits: services done but not paid yet. They are not collected cash until someone
 * presses «تم تسديد الكريدي» (the barber for his own, the owner for all).
 */
export function CreditsCard({
  rows,
  barberName,
  onSettle,
  title,
}: {
  rows: CreditItem[];
  /** owner view: name of the barber of each credit */
  barberName?: (id: string) => string;
  onSettle: (id: string) => Promise<unknown>;
  title?: string;
}) {
  const { t, ask } = usePrefs();
  const total = sum(rows, (r) => Number(r.final_price));
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex flex-1 items-center gap-2 text-lg font-extrabold">
          <Icon3D name="ledger" tone="red" size="sm" /> {title ?? t('creditsTitle')}
        </h2>
        <span className="credit-total num">{money(total)}</span>
      </div>
      <p className="text-xs text-zinc-500">{t('creditsHint')}</p>
      {rows.length === 0 && <p className="text-sm text-zinc-500">{t('creditsNone')}</p>}
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.id} className="credit-row anim-in rounded-2xl p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-black">{r.client_name || '—'}</span>
              {barberName && r.barber_id && <Badge>{barberName(r.barber_id)}</Badge>}
              <span className="num ms-auto text-lg font-black text-red-600 dark:text-red-400">{money(r.final_price)}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
              <span className="num">{fmtDateTime(r.created_at)}</span>
              {r.description && <span>· {r.description}</span>}
              {r.credit_phone && (
                <>
                  <a href={`tel:${r.credit_phone}`} className="num font-bold underline" dir="ltr">
                    {r.credit_phone}
                  </a>
                  <WhatsAppButton phone={r.credit_phone} text={t('waCreditText', { n: r.client_name ?? '', a: money(r.final_price) })} />
                </>
              )}
            </div>
            <ActionButton
              onClick={async () => (await ask({ message: t('settleConfirm', { n: r.client_name ?? '', a: money(r.final_price) }), confirmLabel: t('settleCredit') })) && onSettle(r.id)}
              className="btn3d btn3d-success mt-2 inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm font-black"
            >
              <Ico name="check" /> {t('settleCredit')}
            </ActionButton>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ====================================================================== products wallet */
export interface ProductMoveItem {
  id: string;
  kind: 'sale' | 'purchase';
  product_name: string;
  amount: number;
  created_by?: string;
  created_at: string;
  branch_id?: string;
  deleted_at?: string | null;
}

/**
 * Products wallet (separate from shop expenses): selling a product adds to it, buying new
 * stock takes from it. Balance = sales − purchases.
 */
export function ProductsWallet({
  balance,
  moves,
  onMove,
  onDelete,
  branches,
  branchId,
  setBranchId,
}: {
  balance: number;
  moves: ProductMoveItem[];
  onMove: (body: { kind: 'sale' | 'purchase'; name: string; amount: number }) => Promise<unknown>;
  onDelete?: (id: string) => Promise<unknown>;
  /** owner: choose the salon */
  branches?: { id: string; name: string }[];
  branchId?: string;
  setBranchId?: (id: string) => void;
}) {
  const { t, ask } = usePrefs();
  const [open, setOpen] = useState<null | 'sale' | 'purchase'>(null);
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex flex-1 items-center gap-2 text-lg font-extrabold">
          <Icon3D name="bag" tone="amber" size="sm" /> {t('productsWallet')}
        </h2>
        {branches && setBranchId && (
          <Select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="!w-auto !py-1.5 text-sm">
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        )}
      </div>
      <div className={cx('products-balance', balance < 0 && 'products-balance-neg')}>
        <div className="text-xs font-bold opacity-80">{t('productsBalance')}</div>
        <div className="num text-3xl font-black">{money(balance)}</div>
      </div>
      <p className="text-xs text-zinc-500">{t('productsHint')}</p>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="success" onClick={() => setOpen('sale')}>
          <Ico name="plus" /> {t('productSold')}
        </Button>
        <Button variant="soft" onClick={() => setOpen('purchase')}>
          <Ico name="minus" /> {t('productBought')}
        </Button>
      </div>
      {moves.length > 0 && (
        <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
          {withRunningBalance(moves, balance).slice(0, 15).map(({ m, after }) => (
            <li key={m.id} className={cx('flex flex-wrap items-center gap-2 py-2', m.deleted_at && 'opacity-45')} title={m.deleted_at ? t('deletedNotCounted') : undefined}>
              <Badge tone={m.deleted_at ? 'zinc' : m.kind === 'sale' ? 'green' : 'red'}>{m.kind === 'sale' ? t('productSale') : t('productPurchase')}</Badge>
              <span className={cx('flex-1 font-bold', m.deleted_at && 'line-through')}>{m.product_name}</span>
              {m.deleted_at && <Badge tone="red">{t('deletedTag')}</Badge>}
              <span className="num text-xs text-zinc-500">{fmtDateTime(m.created_at)}</span>
              <span className={cx('num font-black', m.deleted_at ? 'text-zinc-400 line-through' : m.kind === 'sale' ? 'text-emerald-600' : 'text-red-600')}>
                {m.kind === 'sale' ? '+' : '−'}
                {money(m.amount)}
              </span>
              {/* the balance right after this entry (removed entries change nothing) */}
              {!m.deleted_at && <span className="num rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-bold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">= {money(after)}</span>}
              {onDelete && !m.deleted_at && (
                <ActionButton
                  iconOnly
                  className="text-zinc-400 hover:text-red-600"
                  onClick={async () => (await ask({ message: t('confirmDelete'), danger: true, confirmLabel: t('delete') })) && onDelete(m.id)}
                >
                  <Ico name="x" size={12} />
                </ActionButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {open && (
        <ProductMoveModal
          kind={open}
          onClose={() => setOpen(null)}
          onSubmit={async (b) => {
            await onMove({ kind: open, ...b });
            setOpen(null);
          }}
        />
      )}
    </Card>
  );
}

/** newest first: the balance right after each entry, walking back from the current balance */
function withRunningBalance(moves: ProductMoveItem[], current: number) {
  let bal = current;
  return moves.map((m) => {
    const after = Math.round(bal * 100) / 100;
    if (!m.deleted_at) bal -= (m.kind === 'sale' ? 1 : -1) * Number(m.amount);
    return { m, after };
  });
}

function ProductMoveModal({ kind, onClose, onSubmit }: { kind: 'sale' | 'purchase'; onClose: () => void; onSubmit: (b: { name: string; amount: number }) => Promise<unknown> }) {
  const { t } = usePrefs();
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  return (
    <Modal open onClose={onClose} title={<><Ico name="bag" /> {kind === 'sale' ? t('productSold') : t('productBought')}</>}>
      <div className="space-y-3">
        <Field label={t('productName')}>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
        </Field>
        <Field label={`${t('amount')} (DH)`}>
          <Input type="number" inputMode="decimal" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} dir="ltr" />
        </Field>
        <Button
          className="w-full"
          variant={kind === 'sale' ? 'success' : 'primary'}
          disabled={!name.trim() || !(Number(amount) > 0)}
          onClick={() => onSubmit({ name: name.trim(), amount: Number(amount) }).then(() => true, () => null)}
        >
          <Ico name="check" /> {t('save')}
        </Button>
      </div>
    </Modal>
  );
}
