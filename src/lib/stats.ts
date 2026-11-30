import type { MonthlyArchive, ShopExpense, Transaction } from './types';
import { sum } from './format';

export interface Totals {
  count: number;
  revenue: number;
  commission: number;
  shopShare: number;
  tips: number;
  /** hidden owner bonus paid to barbers on top of commission */
  bonus: number;
  expenses: number;
  net: number;
}

export function totals(tx: Transaction[], ex: ShopExpense[]): Totals {
  const shopShare = sum(tx, (x) => x.shop_share_amount);
  const expenses = sum(ex, (x) => x.amount);
  return {
    count: tx.length,
    revenue: sum(tx, (x) => x.final_price),
    commission: sum(tx, (x) => x.commission_amount),
    shopShare,
    tips: sum(tx, (x) => x.baksheesh_amount),
    bonus: sum(tx, (x) => x.bonus_amount ?? 0),
    expenses,
    net: Math.round((shopShare - expenses - sum(tx, (x) => x.bonus_amount ?? 0)) * 100) / 100,
  };
}

export function archiveTotals(a: MonthlyArchive[]): Totals {
  return {
    count: sum(a, (x) => x.transactions_count),
    revenue: sum(a, (x) => x.total_revenue),
    commission: sum(a, (x) => x.total_commission),
    shopShare: sum(a, (x) => x.total_shop_share),
    tips: sum(a, (x) => x.total_baksheesh),
    bonus: sum(a, (x) => x.total_bonus ?? 0),
    expenses: sum(a, (x) => x.total_expenses),
    net: sum(a, (x) => x.net_profit),
  };
}

export function addTotals(a: Totals, b: Totals): Totals {
  const r = { ...a };
  (Object.keys(b) as (keyof Totals)[]).forEach((k) => (r[k] = Math.round((a[k] + b[k]) * 100) / 100));
  return r;
}

export function groupBy<T>(arr: T[], key: (x: T) => string): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  for (const x of arr) (out[key(x)] ||= []).push(x);
  return out;
}
