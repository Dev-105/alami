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
  /** migration 013: open credits ("نوار") of every barber */
  credits?: CreditRow[];
  /** migration 013: products wallet movements (null = migration not run) */
  productMoves?: ProductMove[] | null;
  /** rewards (hidden bonus): rules per barber + today's pools */
  bonusRules?: { barber_id: string; min_amount: number; max_amount: number; is_active: boolean }[];
  bonusPools?: { barber_id: string; total_amount: number; distributed_amount: number }[];
  /** migration 014: owner switches, e.g. { merge_expenses: true } */
  settings?: Record<string, unknown>;
  /** migration 015: customer complaints (null = not run) */
  complaints?: Complaint[] | null;
  /** migration 016: balances barbers sent to the owner, waiting for the cash */
  handovers?: { id: string; from_barber: string; amount: number; created_at: string }[];
  attendance?: { barber_id: string; check_in_at: string; minutes: number; kind: 'on_time' | 'late' | 'early'; amount: number; refunded_at: string | null }[];
  /** customer reviews (المراجعات) with the recorded price */
  reviews?: Review[];
}

export interface CreditRow {
  id: string;
  barber_id: string;
  branch_id?: string;
  client_name: string | null;
  credit_phone: string | null;
  final_price: number;
  description: string | null;
  business_date: string;
  created_at: string;
}

export interface ProductMove {
  id: string;
  branch_id: string;
  barber_id: string | null;
  kind: 'sale' | 'purchase';
  product_name: string;
  amount: number;
  note: string | null;
  created_by: string;
  created_at: string;
  /** migration 014: removed → shown struck through, never counted */
  deleted_at?: string | null;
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
  /** expenses cover all salons (owner merged them) */
  mergedExpenses?: boolean;
}

export type Act = (body: Record<string, unknown>, okMsg?: string) => Promise<unknown>;

export function nameMaps(d: AdminData) {
  const barber = Object.fromEntries(d.barbers.map((b) => [b.id, b.display_name]));
  const branch = Object.fromEntries(d.branches.map((b) => [b.id, b.name]));
  return { barber, branch };
}

export interface Complaint {
  id: string;
  ticket_id: string | null;
  barber_id: string | null;
  branch_id: string | null;
  client_name: string | null;
  rating: number;
  description: string;
  status: 'open' | 'resolved';
  created_at: string;
  /** only on items saved on this phone */
  barber_name?: string;
  ticket?: { client_phone: string | null; queue_number: number; ticket_code: string; service_date: string } | null;
}

export interface Review {
  id: string;
  barber_id: string;
  branch_id: string;
  client_name: string;
  client_phone: string | null;
  rating: number;
  feedback: string | null;
  paid_claim: number | null;
  paid_mismatch: boolean | null;
  service_date: string;
  finished_at: string | null;
  recorded: number | null;
  /** only on items saved on this phone */
  barber_name?: string;
}
