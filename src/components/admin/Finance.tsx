'use client';
import { useState } from 'react';
import { usePrefs } from '@/components/Providers';
import { ActionButton, Badge, Button, Card, Field, Input, Modal, Select } from '@/components/ui';
import { cx, money, sum } from '@/lib/format';
import { fmtDateTime } from '@/lib/time';
import { alamiConfig } from '@/config/alami.config';
import type { I18nKey } from '@/config/i18n';
import { nameMaps, type Act, type AdminData } from './shared';
import { playSound } from '@/lib/sounds';
import { Ico } from '../Icon';
import { CreditsCard, ProductsWallet } from '../Money';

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

export function ExpensesPanel({ data, act }: { data: AdminData; act: Act }) {
  const { t, ask } = usePrefs();
  const names = nameMaps(data);
  const [open, setOpen] = useState(false);
  const [pBranch, setPBranch] = useState(data.branches[0]?.id ?? '');
  const pMoves = (data.productMoves ?? []).filter((m) => m.branch_id === pBranch);
  const pBalance = Math.round(pMoves.filter((m) => !m.deleted_at).reduce((a, m) => a + (m.kind === 'sale' ? 1 : -1) * Number(m.amount), 0) * 100) / 100;
  const pendingPocket = data.expenses.filter((e) => e.paid_by === 'barber_pocket' && !e.reimbursed && !e.deleted_at);

  return (
    <div className="space-y-3">
      {/* credits ("نوار") of every barber: not collected until settled */}
      {data.credits && (
        <CreditsCard
          rows={data.credits}
          barberName={(id) => names.barber[id] ?? '—'}
          onSettle={(id) => act({ type: 'settle_credit', txId: id }, t('creditSettledOk'))}
        />
      )}
      {/* products wallet per salon (independent of the expenses below) */}
      {data.productMoves && (
        <ProductsWallet
          balance={pBalance}
          moves={pMoves}
          branches={data.branches}
          branchId={pBranch}
          setBranchId={setPBranch}
          onMove={(body) => act({ type: 'product_move', branchId: pBranch, ...body })}
          onDelete={(id) => act({ type: 'delete_product_move', id })}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => setOpen(true)}><Ico name="plus" /> {t('addExpense')}</Button>
        <Badge tone="red">
          {t('total')}: <span className="num">{money(sum(data.expenses.filter((x) => !x.deleted_at), (x) => x.amount))}</span>
        </Badge>
        {pendingPocket.length > 0 && (
          <Badge tone="violet">
            {t('paidBarberPocket')} · {t('pending')}: {money(sum(pendingPocket, (x) => x.amount))}
          </Badge>
        )}
      </div>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="text-zinc-500">
            <tr>
              <th className="p-2 text-start">{t('date')}</th>
              <th className="p-2 text-start">{t('description')}</th>
              <th className="p-2">{t('category')}</th>
              <th className="p-2">{t('paidBy')}</th>
              <th className="p-2">{t('amount')}</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {data.expenses.map((e) => (
              // Deleted: whole row faded, kept only for inspection – never part of any total
              <tr key={e.id} className={cx('border-t border-zinc-200 dark:border-zinc-800', e.deleted_at && 'opacity-35')} title={e.deleted_at ? t('deletedNotCounted') : undefined}>
                <td className="num p-2">{e.expense_date}</td>
                <td className="p-2">
                  <div className={cx('font-bold', e.deleted_at && 'line-through')}>
                    {e.description} {e.deleted_at && <Badge tone="red">{t('deletedTag')}</Badge>}
                  </div>
                  <div className="text-xs text-zinc-500">
                    {e.is_shared ? t('allSalons') : names.branch[e.branch_id]} {e.barber_id && `· ${names.barber[e.barber_id] ?? ''}`}
                  </div>
                </td>
                <td className="p-2 text-center">
                  <Badge>{t(catKey[e.category] ?? 'catOther')}</Badge>
                </td>
                <td className="p-2 text-center">
                  <Badge tone={e.paid_by === 'barber_pocket' ? 'violet' : 'zinc'}>{t(paidKey[e.paid_by])}</Badge>
                </td>
                <td className="num p-2 text-center font-black">{money(e.amount)}</td>
                <td className="whitespace-nowrap p-2 text-end">
                  {!e.deleted_at && e.paid_by === 'barber_pocket' &&
                    (e.reimbursed ? (
                      <Badge tone="green"><Ico name="check" size={12} /> {t('reimbursed')}</Badge>
                    ) : (
                      <span className="inline-flex gap-1">
                        <Button size="sm" variant="soft" onClick={() => act({ type: 'reimburse_expense', id: e.id, toWallet: true }).then(() => playSound('cash')).catch(() => null)}>
                          <Ico name="wallet" /> {t('reimburseToWallet')}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => act({ type: 'reimburse_expense', id: e.id, toWallet: false }).catch(() => null)}>
                          <Ico name="cash" /> {t('reimburseCash')}
                        </Button>
                      </span>
                    ))}
                  {!e.deleted_at && <ActionButton iconOnly className="ms-2 text-red-600" onClick={async () => (await ask({ message: `${e.description} · ${money(e.amount)} — ${t('confirmDelete')}`, danger: true, confirmLabel: t('delete') })) && act({ type: 'delete_expense', id: e.id }).catch(() => null)}>
                    <Ico name="x" />
                  </ActionButton>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {open && <ExpenseModal data={data} onClose={() => setOpen(false)} act={act} />}
    </div>
  );
}

function ExpenseModal({ data, onClose, act }: { data: AdminData; onClose: () => void; act: Act }) {
  const { t } = usePrefs();
  const merged = data.settings?.merge_expenses === true;
  const [f, setF] = useState({ branch_id: merged ? 'all' : (data.branches[0]?.id ?? ''), barber_id: '', description: '', category: 'supplies', amount: '', paid_by: 'owner', expense_date: data.today });
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Modal open onClose={onClose} title={t('addExpense')}>
      <div className="space-y-3">
        <Field label={t('branch')}>
          <Select value={f.branch_id} onChange={(e) => set('branch_id', e.target.value)}>
            {merged && <option value="all">{t('allSalons')}</option>}
            {data.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('description')}>
          <Input value={f.description} onChange={(e) => set('description', e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('amount')}>
            <Input type="number" value={f.amount} onChange={(e) => set('amount', e.target.value)} dir="ltr" />
          </Field>
          <Field label={t('date')}>
            <Input type="date" value={f.expense_date} onChange={(e) => set('expense_date', e.target.value)} dir="ltr" />
          </Field>
          <Field label={t('category')}>
            <Select value={f.category} onChange={(e) => set('category', e.target.value)}>
              {alamiConfig.expenses.categories.map((c) => (
                <option key={c} value={c}>
                  {t(catKey[c])}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('paidBy')}>
            <Select value={f.paid_by} onChange={(e) => set('paid_by', e.target.value)}>
              {Object.entries(paidKey).map(([k, v]) => (
                <option key={k} value={k}>
                  {t(v)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {f.paid_by === 'barber_pocket' && (
          <Field label={t('barber')}>
            <Select value={f.barber_id} onChange={(e) => set('barber_id', e.target.value)}>
              <option value="">—</option>
              {data.barbers
                .filter((b) => b.branch_id === f.branch_id)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.display_name}
                  </option>
                ))}
            </Select>
          </Field>
        )}
        <Button className="w-full" onClick={() => act({ type: 'add_expense', ...f, amount: Number(f.amount) }).then(onClose).catch(() => null)}>
          {t('save')}
        </Button>
      </div>
    </Modal>
  );
}

export { LogsPanel } from './Operations';
