'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePrefs } from '@/components/Providers';
import { Badge, Card, Field, Input, Select, Spinner, Stat } from '@/components/ui';
import { useLiveData } from '@/lib/hooks';
import { alamiConfig } from '@/config/alami.config';
import type { I18nKey } from '@/config/i18n';
import { cx, money, sum } from '@/lib/format';
import { fmtDateTime, fmtTime } from '@/lib/time';
import type { PriceLog, ShopExpense, Transaction, WalletAdjustment } from '@/lib/types';
import { nameMaps, type AdminData, type ReportData } from './shared';
import { OWNER_REFRESH_EVENT } from './Overview';
import { Ico, serviceIcon } from '../Icon';

/**
 * Owner report "تقرير المسؤول": EVERY money operation of the chosen day, immediately –
 * services (money in), wallet credits / deductions / payouts, expenses – with who did it.
 * Previous values (price before an edit, balance before an adjustment…) stay tucked
 * inside each row's expand arrow instead of being mixed into the main list.
 * Deleted expenses: whole row faded, never counted in any total.
 */

const catKey: Record<string, I18nKey> = {
  supplies: 'catSupplies',
  drinks: 'catDrinks',
  cleaning: 'catCleaning',
  equipment: 'catEquipment',
  rent: 'catRent',
  water: 'catWater',
  electricity: 'catElectricity',
  internet: 'catInternet',
  loyalty: 'catLoyalty',
  other: 'catOther',
};
const paidKey: Record<string, I18nKey> = { shop_cash: 'paidShopCash', barber_pocket: 'paidBarberPocket', owner: 'paidOwner' };
const walletKey: Record<string, I18nKey> = {
  deduction: 'deduction',
  full_payout: 'fullWithdrawal',
  partial_payout: 'customAmount',
  rollover_save: 'saveRollover',
  rollover_release: 'releaseSavings',
  bonus: 'bonus',
  reimbursement: 'reimbursed',
  credit_hold: 'ledgerCreditHold',
  credit_paid: 'ledgerCreditPaid',
  late_hold: 'ledgerLateHold',
  late_refund: 'ledgerLateRefund',
  early_bonus: 'ledgerEarlyBonus',
  transfer_out: 'ledgerTransferOut',
  transfer_in: 'ledgerTransferIn',
  owner_handover: 'ledgerHandover',
  handover_return: 'ledgerHandoverReturn',
};

type Op =
  | { kind: 'service'; id: string; at: string; barberId: string | null; amount: number; tx: Transaction; logs: PriceLog[]; wallet: WalletAdjustment[] }
  | { kind: 'wallet'; id: string; at: string; barberId: string | null; amount: number; adj: WalletAdjustment }
  | { kind: 'expense'; id: string; at: string; barberId: string | null; amount: number; exp: ShopExpense; deleted: boolean };

const GROUPED = '__grouped';
const VIEW_KEY = 'alami-owner-ops-view';

export function LogsPanel({ data }: { data: AdminData }) {
  const { t, lang } = usePrefs();
  const names = nameMaps(data);
  const [day, setDay] = useState(data.today); // primary filter: today by default
  const [branchId, setBranchId] = useState('');
  const [barber, setBarber] = useState(''); // '' = all (by time) · GROUPED · <barber id>
  const [open, setOpen] = useState<Set<string>>(new Set());

  // remember the barber / branch view (the date always starts on today)
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(VIEW_KEY) || '{}');
      if (typeof s.barber === 'string') setBarber(s.barber);
      if (typeof s.branchId === 'string') setBranchId(s.branchId);
    } catch {}
  }, []);
  useEffect(() => localStorage.setItem(VIEW_KEY, JSON.stringify({ barber, branchId })), [barber, branchId]);

  const live = useLiveData<ReportData>(`/api/admin/report?from=${day}&to=${day}${branchId ? `&branchId=${branchId}` : ''}`, {
    snapshotKey: `admin-ops:${day}:${branchId || 'all'}`,
  });
  // header refresh button + any owner action (new admin data) → same fresh list
  const { refresh, reload } = live;
  useEffect(() => {
    window.addEventListener(OWNER_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(OWNER_REFRESH_EVENT, refresh);
  }, [refresh]);
  const firstData = useRef(true);
  useEffect(() => {
    if (firstData.current) {
      firstData.current = false;
      return;
    }
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const r = live.data;
  const svcName = useMemo(() => Object.fromEntries(data.services.map((s) => [s.id, s])), [data.services]);

  const ops = useMemo<Op[]>(() => {
    if (!r) return [];
    const logsByTx = new Map<string, PriceLog[]>();
    for (const l of r.priceLogs ?? []) logsByTx.set(l.transaction_id, [...(logsByTx.get(l.transaction_id) ?? []), l]);
    const walletByTx = new Map<string, WalletAdjustment[]>();
    const out: Op[] = [];
    for (const w of r.walletAdjustments as (WalletAdjustment & { transaction_id?: string | null })[]) {
      // commission / price-edit lines belong to their service → shown inside its expand arrow
      if (w.type === 'commission' || w.type === 'price_edit') {
        if (w.transaction_id) walletByTx.set(w.transaction_id, [...(walletByTx.get(w.transaction_id) ?? []), w]);
        continue;
      }
      out.push({ kind: 'wallet', id: w.id, at: w.created_at, barberId: w.barber_id, amount: Number(w.amount), adj: w });
    }
    for (const tx of r.transactions)
      out.push({ kind: 'service', id: tx.id, at: tx.created_at, barberId: tx.barber_id, amount: Number(tx.final_price), tx, logs: logsByTx.get(tx.id) ?? [], wallet: walletByTx.get(tx.id) ?? [] });
    for (const e of r.expenses) out.push({ kind: 'expense', id: e.id, at: e.created_at, barberId: e.barber_id, amount: -Number(e.amount), exp: e, deleted: false });
    for (const e of r.deletedExpenses ?? []) out.push({ kind: 'expense', id: e.id, at: e.created_at, barberId: e.barber_id, amount: -Number(e.amount), exp: e, deleted: true });
    return out.sort((a, b) => b.at.localeCompare(a.at));
  }, [r]);

  const barberOptions = data.barbers.filter((b) => !branchId || b.branch_id === branchId);
  const visible = barber && barber !== GROUPED ? ops.filter((o) => o.barberId === barber) : ops;

  // Grouped: all of barber 1, then barber 2 … (chair order), then salon-level operations
  const groups: { key: string; title: string; rows: Op[] }[] = useMemo(() => {
    if (barber !== GROUPED) return [{ key: 'all', title: '', rows: visible }];
    const order = barberOptions.map((b) => b.id);
    const ids = [...new Set(visible.map((o) => o.barberId ?? ''))].sort((a, b) => {
      const ia = a ? order.indexOf(a) : 1e9;
      const ib = b ? order.indexOf(b) : 1e9;
      return (ia < 0 ? 1e8 : ia) - (ib < 0 ? 1e8 : ib);
    });
    return ids.map((id) => ({ key: id || 'salon', title: id ? (names.barber[id] ?? '—') : t('opsSalonLevel'), rows: visible.filter((o) => (o.barberId ?? '') === id) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [barber, visible, branchId, data.barbers]);

  // Totals: counted operations only (deleted expenses never count)
  const credits = sum(visible.filter((o) => o.kind === 'wallet' && o.amount > 0), (o) => o.amount);
  const debits = sum(visible.filter((o) => o.kind === 'wallet' && o.amount < 0), (o) => -o.amount);
  const expenses = sum(visible.filter((o) => o.kind === 'expense' && !o.deleted), (o) => -o.amount);

  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const who = (by: string | null | undefined, barberId: string | null) => {
    if (!by || by === 'system') return barberId ? (names.barber[barberId] ?? t('opBySystem')) : t('opBySystem');
    if (by === 'owner' || by.startsWith('owner')) return t('opByOwner');
    if (by === 'barber') return barberId ? (names.barber[barberId] ?? t('barber')) : t('barber');
    if (by.startsWith('barber:')) return by.slice(7);
    return by;
  };

  function row(o: Op) {
    const isOpen = open.has(o.id);
    let icon: React.ReactNode, title: React.ReactNode, sub: React.ReactNode, by: string, hasPrev = false;
    if (o.kind === 'service') {
      const tx = o.tx;
      const svc = tx.service_ids.map((id) => svcName[id]).filter(Boolean);
      icon = <Ico name={serviceIcon(svc[0]?.emoji)} />;
      title = tx.description || svc.map((s) => (lang === 'ar' ? s.name_ar : s.name_darja)).join(' + ') || t('ledgerService');
      sub = tx.client_name;
      by = names.barber[tx.barber_id] ?? t('barber');
      hasPrev = o.logs.length > 0 || Number(tx.expected_price) !== Number(tx.final_price);
    } else if (o.kind === 'wallet') {
      icon = <Ico name={o.amount < 0 ? 'minus' : 'plus'} />;
      title = t(walletKey[o.adj.type] ?? 'ledgerService');
      sub = o.adj.reason;
      by = who(o.adj.created_by, null);
      hasPrev = true;
    } else {
      icon = <Ico name="cart" />;
      title = o.exp.description;
      sub = t(catKey[o.exp.category] ?? 'catOther');
      by = who(o.exp.created_by ?? (o.exp.barber_id && o.exp.paid_by === 'barber_pocket' ? 'barber' : 'owner'), o.exp.barber_id);
    }
    const tone = o.kind === 'expense' ? 'text-red-600' : o.amount < 0 ? 'text-red-600' : 'text-emerald-600';
    const deleted = o.kind === 'expense' && o.deleted;
    return (
      <li key={o.id} className={cx(deleted && 'opacity-50')}>
        <button type="button" aria-expanded={isOpen} onClick={() => toggle(o.id)} className="flex min-h-16 w-full items-center gap-3 py-2.5 text-start">
          <span className="text-xl text-zinc-400">{icon}</span>
          <span className="min-w-0 flex-1">
            <span className={cx('block truncate text-base font-bold', deleted && 'line-through')}>{title}</span>
            <span className="block truncate text-sm text-zinc-500">
              <span className="num">{fmtTime(o.at)}</span> · {o.barberId ? (names.barber[o.barberId] ?? '—') : t('opsSalonLevel')}
              {sub && <> · {sub}</>}
            </span>
            {(deleted || (hasPrev && o.kind === 'service')) && (
              <Badge tone={deleted ? 'red' : 'amber'} className="mt-1">
                {deleted ? t('deletedTag') : t('prevValues')}
              </Badge>
            )}
          </span>
          <span className={cx('num whitespace-nowrap text-lg font-black', tone)} dir="ltr">
            {o.amount > 0 ? '+' : '−'}
            {money(Math.abs(o.amount))}
          </span>
          <Ico name="chevron" size={14} className={cx('shrink-0 text-zinc-400 transition-transform', isOpen && 'rotate-180')} />
        </button>
        {isOpen && (
          <div className="mb-3 rounded-2xl bg-zinc-100 p-3 text-sm dark:bg-zinc-800">
            <div className="mb-1 text-zinc-500">
              {t('opBy')}: <b className="text-zinc-900 dark:text-zinc-100">{by}</b>
            </div>
            <Details o={o} names={names.barber} />
          </div>
        )}
      </li>
    );
  }

  return (
    <div className="space-y-3">
      <Card className="space-y-3">
        <Field label={t('date')}>
          <div className="flex gap-1.5">
            <Input type="date" value={day} max={data.today} onChange={(e) => e.target.value && setDay(e.target.value)} dir="ltr" />
            {day !== data.today && (
              <button onClick={() => setDay(data.today)} className="btn3d btn3d-soft whitespace-nowrap rounded-xl px-2.5 text-xs font-bold">
                {t('today')}
              </button>
            )}
          </div>
        </Field>
        <div className={cx('grid gap-3', data.branches.length > 1 && 'grid-cols-2')}>
        <Field label={t('barber')}>
          <Select value={barber} onChange={(e) => setBarber(e.target.value)}>
            <option value="">{t('opsAllByTime')}</option>
            <option value={GROUPED}>{t('opsGrouped')}</option>
            {barberOptions.map((b) => (
              <option key={b.id} value={b.id}>
                {b.display_name}
              </option>
            ))}
          </Select>
        </Field>
        {data.branches.length > 1 && <Field label={t('branch')}>
          <Select value={branchId} onChange={(e) => (setBranchId(e.target.value), setBarber((x) => (x === GROUPED || !x ? x : '')))}>
            <option value="">{t('allBranches')}</option>
            {data.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>}
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {/* movement metrics only – revenue / profit KPIs live in the overview */}
        <Stat label={t('opsCount')} value={visible.filter((o) => !(o.kind === 'expense' && o.deleted)).length} />
        <Stat label={t('opsPriceEdits')} value={visible.filter((o) => o.kind === 'service' && o.logs.length > 0).length} tone="amber" />
        <Stat label={t('opsCredits')} value={money(credits)} tone="green" />
        <Stat label={t('opsDebits')} value={money(debits + expenses)} tone="red" />
      </div>

      {!r && (live.error ? <Card className="text-red-600">{live.error.message}</Card> : <Spinner />)}
      {r && (
        <Card>
          {visible.length === 0 && <p className="py-6 text-center text-zinc-500">{t('opsEmpty')}</p>}
          {groups.map((g) => (
            <section key={g.key} className={cx(g.title && 'pb-4')}>
              {g.title && (
                <h2 className="flex items-center gap-2 rounded-xl bg-brand-500/15 px-3 py-2 text-lg font-black">
                  <Ico name="barber" /> <span className="flex-1">{g.title}</span>
                  <span className="num text-base">{money(sum(g.rows.filter((o) => !(o.kind === 'expense' && o.deleted)), (o) => o.amount))}</span>
                </h2>
              )}
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">{g.rows.map(row)}</ul>
            </section>
          ))}
        </Card>
      )}
    </div>
  );
}

/** Expanded content: previous values + full detail of one operation. */
function Details({ o, names }: { o: Op; names: Record<string, string> }) {
  const { t } = usePrefs();
  const line = (label: React.ReactNode, value: React.ReactNode, cls?: string) => (
    <div className="flex justify-between gap-3 py-0.5">
      <span className="text-zinc-500">{label}</span>
      <span className={cx('num font-bold', cls)}>{value}</span>
    </div>
  );
  if (o.kind === 'service') {
    const tx = o.tx;
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          {line(t('expectedPrice'), money(tx.expected_price))}
          {line(t('finalPrice'), money(tx.final_price), Number(tx.final_price) < Number(tx.expected_price) ? 'text-red-600' : undefined)}
          {line(t('commission'), money(tx.commission_amount))}
          {line(t('shopShare'), money(tx.shop_share_amount))}
          {Number(tx.bonus_amount) > 0 && line(t('bonus_short'), money(tx.bonus_amount))}
          {Number(tx.baksheesh_amount) > 0 && line(t('baksheesh'), money(tx.baksheesh_amount))}
          {tx.discrepancy_reason && line(t('reason'), tx.discrepancy_reason)}
        </div>
        <div>
          <div className="mb-1 flex items-center gap-1 font-black">
            <Ico name="history" size={12} /> {t('prevValues')}
          </div>
          {o.logs.length === 0 && Number(tx.expected_price) === Number(tx.final_price) && <div className="text-zinc-500">{t('noPrevValues')}</div>}
          {Number(tx.expected_price) !== Number(tx.final_price) && o.logs.length === 0 && (
            <div className="py-0.5">
              <span className="num font-bold">{money(tx.expected_price)} → {money(tx.final_price)}</span>
              <span className="text-zinc-500"> · {t('expectedPrice')}</span>
            </div>
          )}
          <ul className="space-y-1">
            {o.logs.map((l) => (
              <li key={l.id} className="rounded-lg bg-white p-1.5 dark:bg-zinc-800">
                <span className={cx('num font-black', l.new_price < l.old_price ? 'text-red-600' : 'text-emerald-600')}>
                  {money(l.old_price)} → {money(l.new_price)}
                </span>
                {Number(l.old_baksheesh) !== Number(l.new_baksheesh) && (
                  <span className="num ms-2 text-zinc-500">
                    ({t('baksheesh')} {money(l.old_baksheesh)} → {money(l.new_baksheesh)})
                  </span>
                )}
                <div className="text-zinc-500">
                  {fmtDateTime(l.created_at)} · {l.edited_by.startsWith('barber:') ? l.edited_by.slice(7) : l.edited_by.startsWith('owner') ? t('opByOwner') : l.edited_by}
                  {l.reason && ` · ${l.reason}`}
                </div>
              </li>
            ))}
          </ul>
          {o.wallet.length > 0 && (
            <div className="mt-2 text-zinc-500">
              {t('balance')} ({names[tx.barber_id] ?? ''}):{' '}
              {o.wallet.map((w) => (
                <span key={w.id} className="num me-2 font-bold">
                  {money(Number(w.balance_after) - Number(w.amount))} → {money(w.balance_after)}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }
  if (o.kind === 'wallet') {
    const w = o.adj;
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          {line(t('balanceBefore'), money(Number(w.balance_after) - Number(w.amount)))}
          {line(t('amount'), `${Number(w.amount) > 0 ? '+' : ''}${money(w.amount)}`, Number(w.amount) < 0 ? 'text-red-600' : 'text-emerald-600')}
          {line(t('balanceAfter'), money(w.balance_after))}
          {Number(w.savings_delta) !== 0 && line(t('saveRollover'), money(w.savings_delta))}
        </div>
        <div>
          {w.reason && line(t('reason'), w.reason)}
          {w.note && line(t('note'), w.note)}
          {line(t('time'), fmtDateTime(w.created_at))}
        </div>
      </div>
    );
  }
  const e = o.exp;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        {line(t('category'), t(catKey[e.category] ?? 'catOther'))}
        {line(t('paidBy'), t(paidKey[e.paid_by] ?? 'paidOwner'))}
        {e.paid_by === 'barber_pocket' && line(t('reimbursed'), e.reimbursed ? '✓' : '—')}
      </div>
      <div>
        {line(t('date'), e.expense_date)}
        {line(t('time'), fmtDateTime(e.created_at))}
        {e.deleted_at && line(t('deletedTag'), fmtDateTime(e.deleted_at), 'text-red-600')}
        {o.deleted && <div className="mt-1 font-bold text-red-600">{t('deletedNotCounted')}</div>}
      </div>
    </div>
  );
}
