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

const catKey: Record<string, I18nKey> = {
  supplies: 'catSupplies',
  drinks: 'catDrinks',
  cleaning: 'catCleaning',
  equipment: 'catEquipment',
  rent: 'catRent',
  water: 'catWater',
  electricity: 'catElectricity',
  internet: 'catInternet',
  other: 'catOther',
};
const paidKey: Record<string, I18nKey> = { shop_cash: 'paidShopCash', barber_pocket: 'paidBarberPocket', owner: 'paidOwner' };

export function ExpensesPanel({ data, act }: { data: AdminData; act: Act }) {
  const { t, ask } = usePrefs();
  const names = nameMaps(data);
  const [open, setOpen] = useState(false);
  const pendingPocket = data.expenses.filter((e) => e.paid_by === 'barber_pocket' && !e.reimbursed);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => setOpen(true)}><Ico name="plus" /> {t('addExpense')}</Button>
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
              <tr key={e.id} className="border-t border-zinc-200 dark:border-zinc-800">
                <td className="num p-2">{e.expense_date}</td>
                <td className="p-2">
                  <div className="font-bold">{e.description}</div>
                  <div className="text-xs text-zinc-500">
                    {names.branch[e.branch_id]} {e.barber_id && `· ${names.barber[e.barber_id] ?? ''}`}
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
                  {e.paid_by === 'barber_pocket' &&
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
                  <ActionButton iconOnly className="ms-2 text-red-600" onClick={async () => (await ask({ message: `${e.description} · ${money(e.amount)} — ${t('confirmDelete')}`, danger: true, confirmLabel: t('delete') })) && act({ type: 'delete_expense', id: e.id }).catch(() => null)}>
                    <Ico name="x" />
                  </ActionButton>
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
  const [f, setF] = useState({ branch_id: data.branches[0]?.id ?? '', barber_id: '', description: '', category: 'supplies', amount: '', paid_by: 'owner', expense_date: data.today });
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Modal open onClose={onClose} title={t('addExpense')}>
      <div className="space-y-3">
        <Field label={t('branch')}>
          <Select value={f.branch_id} onChange={(e) => set('branch_id', e.target.value)}>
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

export function LogsPanel({ data }: { data: AdminData }) {
  const { t } = usePrefs();
  const names = nameMaps(data);
  return (
    <Card className="overflow-x-auto p-0">
      <table className="w-full text-sm">
        <thead className="text-zinc-500">
          <tr>
            <th className="p-2 text-start">{t('time')}</th>
            <th className="p-2 text-start">{t('barber')}</th>
            <th className="p-2">{t('oldNew')}</th>
            <th className="p-2">{t('baksheesh')}</th>
            <th className="p-2 text-start">{t('reason')}</th>
            <th className="p-2">{t('editedBy')}</th>
          </tr>
        </thead>
        <tbody>
          {data.priceLogs.length === 0 && (
            <tr>
              <td colSpan={6} className="p-4 text-center text-zinc-500">
                —
              </td>
            </tr>
          )}
          {data.priceLogs.map((l) => {
            const down = l.new_price < l.old_price;
            return (
              <tr key={l.id} className="border-t border-zinc-200 dark:border-zinc-800">
                <td className="num p-2 text-xs">{fmtDateTime(l.created_at)}</td>
                <td className="p-2 font-bold">{names.barber[l.barber_id] ?? '—'}</td>
                <td className={cx('num p-2 text-center font-black', down ? 'text-red-600' : 'text-emerald-600')}>
                  {money(l.old_price)} → {money(l.new_price)}
                </td>
                <td className="num p-2 text-center">
                  {money(l.old_baksheesh)} → {money(l.new_baksheesh)}
                </td>
                <td className="p-2">{l.reason || '—'}</td>
                <td className="p-2 text-center text-xs">{l.edited_by}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}
