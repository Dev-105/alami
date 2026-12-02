'use client';
import type {
  Barber,
  Branch,
  DayOff,
  Game,
  MonthlyArchive,
  QueueTicket,
  StoreProduct,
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
  /** migration 009 – empty until it is run */
  requests?: QueueTicket[];
  games?: Game[];
  products?: StoreProduct[];
  paidMismatches?: (Pick<QueueTicket, 'id' | 'ticket_code' | 'client_name' | 'client_phone' | 'barber_id' | 'branch_id' | 'service_date' | 'expected_price'> & {
    paid_claim: number | null;
    rating: number | null;
    feedback: string | null;
  })[];
  redemptions?: {
    id: string;
    points_used: number;
    discount_dh: number;
    free: boolean;
    created_at: string;
    customer: { phone: string; name: string | null; coins: number } | null;
    product: { name: string; price_dh: number; points_price: number } | null;
  }[];
  loyaltyReady?: boolean;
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
