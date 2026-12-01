'use client';
import type {
  Barber,
  Branch,
  DayOff,
  MonthlyArchive,
  PriceLog,
  PublicBarberDay,
  ServiceBubble,
  ShopExpense,
  SpecialOffer,
  Transaction,
  WalletAdjustment,
} from '@/lib/types';

export interface AdminData {
  today: string;
  branches: Branch[];
  barbers: Barber[];
  services: ServiceBubble[];
  offers: SpecialOffer[];
  priceLogs: PriceLog[];
  expenses: ShopExpense[];
  archives: MonthlyArchive[];
  daysOff: DayOff[];
  live: Record<string, PublicBarberDay[]>;
}

export interface ReportData {
  transactions: Transaction[];
  expenses: ShopExpense[];
  walletAdjustments: WalletAdjustment[];
  archives: MonthlyArchive[];
  /** Soft-deleted expenses of the period: display only, never in totals. */
  deletedExpenses?: ShopExpense[];
  /** Price edits of the period (expandable "previous values"). */
  priceLogs?: PriceLog[];
}

export type Act = (body: Record<string, unknown>, okMsg?: string) => Promise<unknown>;

export function nameMaps(d: AdminData) {
  const barber = Object.fromEntries(d.barbers.map((b) => [b.id, b.display_name]));
  const branch = Object.fromEntries(d.branches.map((b) => [b.id, b.name]));
  return { barber, branch };
}
