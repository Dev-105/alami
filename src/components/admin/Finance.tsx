'use client';
import { useState } from 'react';
import { usePrefs } from '@/components/Providers';
import { ActionButton, Badge, Button, Card, Field, Fold, Input, Modal, Select } from '@/components/ui';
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
  const [all, setAll] = useState(false);
  const [pBranch, setPBranch] = useState(data.branches[0]?.id ?? '');
  const pMoves = (data.productMoves ?? []).filter((m) => m.branch_id === pBranch);
  const pBalance = Math.round(pMoves.filter((m) => !m.deleted_at).reduce((a, m) => a + (m.kind === 'sale' ? 1 : -1) * Number(m.amount), 0) * 100) / 100;
  const pendingPocket = data.expenses.filter((e) => e.paid_by === 'barber_pocket' && !e.reimbursed && !e.deleted_at);

  return (
    <div className="space-y-3">
      <Button size="lg" className="w-full" onClick={() => setOpen(true)}>
        <Ico name="plus" /> {t('addExpense')}
      </Button>
      {pendingPocket.length > 0 && (
        <p className="rounded-2xl bg-amber-100 p-3 text-base font-bold text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          {t('pocketOwed')}: <span className="num">{money(sum(pendingPocket, (x) => x.amount))}</span>
        </p>
      )}
      <Card>
        <div className="flex items-center justify-between gap-3 text-lg font-extrabold">
          <h2>{t('expenses')}</h2>
          <span className="num text-red-600 dark:text-red-400">{money(sum(data.expenses.filter((x) => !x.deleted_at), (x) => x.amount))}</span>
        </div>
        {data.expenses.length === 0 && <p className="py-6 text-center text-zinc-500">{t('nothingYet')}</p>}
        <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {(all ? data.expenses : data.expenses.slice(0, 12)).map((e) => (
            // Deleted: faded, kept only for inspection – never part of any total
            <li key={e.id} className={cx('py-3', e.deleted_at && 'opacity-50')} title={e.deleted_at ? t('deletedNotCounted') : undefined}>
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className={cx('text-base font-bold', e.deleted_at && 'line-through')}>{e.description}</div>
                  <div className="text-sm text-zinc-500">
                    <span className="num">{e.expense_date}</span> · {t(catKey[e.category] ?? 'catOther')} · {t(paidKey[e.paid_by])}
                    {e.barber_id && ` · ${names.barber[e.barber_id] ?? ''}`}
                    {data.branches.length > 1 && ` · ${e.is_shared ? t('allSalons') : names.branch[e.branch_id]}`}
                  </div>
                  {e.deleted_at && <Badge tone="red">{t('deletedTag')}</Badge>}
                  {!e.deleted_at && e.paid_by === 'barber_pocket' && e.reimbursed && <Badge tone="green"><Ico name="check" size={12} /> {t('reimbursed')}</Badge>}
                </div>
                <span className="num text-lg font-black">{money(e.amount)}</span>
                {!e.deleted_at && (
                  <ActionButton
                    iconOnly
                    aria-label={t('delete')}
                    className="grid h-11 w-11 place-items-center text-red-600"
                    onClick={async () => (await ask({ message: `${e.description} · ${money(e.amount)} — ${t('confirmDelete')}`, danger: true, confirmLabel: t('delete') })) && act({ type: 'delete_expense', id: e.id }).catch(() => null)}
                  >
                    <Ico name="trash" />
                  </ActionButton>
                )}
              </div>
              {/* paid from the barber's pocket: give it back, in cash or in his bank */}
              {!e.deleted_at && e.paid_by === 'barber_pocket' && !e.reimbursed && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Button variant="soft" onClick={() => act({ type: 'reimburse_expense', id: e.id, toWallet: false }).catch(() => null)}>
                    <Ico name="cash" /> {t('reimburseCash')}
                  </Button>
                  <Button variant="soft" onClick={() => act({ type: 'reimburse_expense', id: e.id, toWallet: true }).then(() => playSound('cash')).catch(() => null)}>
                    <Ico name="plus" /> {t('reimburseToWallet')}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {!all && data.expenses.length > 12 && (
          <Button variant="ghost" className="mt-2 w-full" onClick={() => setAll(true)}>
            {t('showAll')} (<span className="num">{data.expenses.length}</span>)
          </Button>
        )}
      </Card>
      {/* credits ("نوار") of every barber: not collected until settled */}
      {data.credits && data.credits.length > 0 && (
        <CreditsCard
          rows={data.credits}
          barberName={(id) => names.barber[id] ?? '—'}
          onSettle={(id) => act({ type: 'settle_credit', txId: id }, t('creditSettledOk'))}
        />
      )}
      {/* products wallet per salon (independent of the expenses below) */}
      {data.productMoves && (
        <Fold icon="bag" tone="amber" title={t('productsWallet')} note={money(pBalance)}>
        <ProductsWallet
          balance={pBalance}
          moves={pMoves}
          branches={data.branches}
          branchId={pBranch}
          setBranchId={setPBranch}
          onMove={(body) => act({ type: 'product_move', branchId: pBranch, ...body })}
          onDelete={(id) => act({ type: 'delete_product_move', id })}
        />
        </Fold>
      )}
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
