export type ChairStatus = 'available' | 'on_break' | 'closed';
export type TicketStatus = 'requested' | 'waiting' | 'called' | 'in_service' | 'done' | 'cancelled' | 'no_show' | 'rejected';
export const ACTIVE_STATUSES: TicketStatus[] = ['waiting', 'called', 'in_service'];

export interface Branch {
  id: string;
  name: string;
  slug: string;
  address: string | null;
  location_url: string | null;
  phone: string | null;
  open_time: string;
  close_time: string;
  default_slot_minutes: number;
  next_day_booking_enabled: boolean;
  is_active: boolean;
}

/** [start, end] 'HH:MM' per weekday (0 = Sunday); `pin` = today's hours, kept when he edits them. */
export interface DayHours {
  days: Record<string, [string, string]>;
  pin?: { date: string; h: [string, string] | null };
}

export interface Barber {
  id: string;
  branch_id: string;
  display_name: string;
  chair_number: number;
  barber_qr_code: string;
  commission_rate: number;
  chair_status: ChairStatus;
  is_present_today: boolean;
  is_active: boolean;
  is_frozen: boolean;
  wallet_balance: number;
  saved_rollover_balance: number;
  /** Barber-chosen waiting time for a called client (migration 004). */
  grace_minutes?: number;
  /** migration 016 – own working hours (empty = the salon's, every day) */
  work_start?: string | null;
  work_end?: string | null;
  work_days?: number[] | null;
  extra_work_date?: string | null;
  /** migration 017 – the barber's own hours per weekday, inside the owner's timeframe */
  day_hours?: DayHours | null;
  /** migration 018 – bank sign-in (owner screens only) and how he is paid */
  bank_login?: string | null;
  has_bank_password?: boolean;
  payout_mode?: 'daily' | 'weekly' | 'monthly';
  /** Only sent to the owner: secret for the barber's quick-login QR. */
  login_token?: string;
}

export interface ServiceBubble {
  id: string;
  branch_id: string;
  name_darja: string;
  name_ar: string;
  emoji: string | null;
  duration_minutes: number;
  price: number;
  sort_order: number;
  is_active: boolean;
  /** migration 014: pre-chosen for customers when they book */
  is_preselected?: boolean;
}

export interface SpecialOffer {
  id: string;
  branch_id: string;
  title_darja: string;
  title_ar: string;
  description_darja: string | null;
  description_ar: string | null;
  days_of_week: number[] | null;
  start_time: string | null;
  end_time: string | null;
  price: number;
  duration_minutes: number;
  included_service_ids: string[];
  valid_from: string | null;
  valid_to: string | null;
  is_active: boolean;
  show_to_clients: boolean;
}

export interface ScheduleRule {
  id: string;
  barber_id: string;
  kind: 'break' | 'away_until_close';
  label: 'morning' | 'lunch' | 'evening' | 'custom' | 'away';
  start_time: string;
  end_time: string | null;
  days_of_week: number[] | null;
  effective_from: string;
  effective_to: string | null;
  is_active: boolean;
}

export interface DayOff {
  id: string;
  barber_id: string;
  start_date: string;
  end_date: string;
  reason: string | null;
}

export interface QueueTicket {
  id: string;
  branch_id: string;
  barber_id: string;
  ticket_code: string;
  queue_number: number;
  service_date: string;
  client_name: string;
  client_phone: string | null;
  is_walk_in: boolean;
  is_booking: boolean;
  requested_slot_at: string | null;
  sort_at: string;
  service_ids: string[];
  offer_id: string | null;
  duration_minutes: number;
  expected_price: number;
  status: TicketStatus;
  base_estimated_at: string | null;
  current_estimated_at: string | null;
  early_possible_at: string | null;
  called_at: string | null;
  /** Grace copied when the ticket was called. */
  grace_minutes?: number | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  /** migration 009 */
  request_note?: string | null;
  customer_id?: string | null;
  game_reward?: GameReward | null;
  rating?: number | null;
  feedback?: string | null;
  paid_claim?: number | null;
  paid_mismatch?: boolean;
  coins_awarded?: number | null;
  /** migration 016: closed by the app (forgotten Start / Finish) */
  auto_closed?: boolean;
}

export type GameKind = 'wheel' | 'raffle' | 'scratch' | 'quiz' | 'giftbox';
export type RewardType = 'service' | 'item' | 'percent' | 'coins';

/** Prize snapshot stored on the ticket (and the play) when a customer wins. */
export interface GameReward {
  gameId: string;
  game: string;
  kind: GameKind;
  type: RewardType;
  value: number;
  label: string;
}

export interface Game {
  id: string;
  branch_id: string | null;
  kind: GameKind;
  title: string;
  description: string | null;
  is_active: boolean;
  starts_at: string | null;
  ends_at: string | null;
  show_countdown: boolean;
  eligible_service_ids: string[];
  max_winners: number;
  win_chance: number;
  require_phone: boolean;
  reward_type: RewardType;
  reward_value: number;
  reward_label: string | null;
  /** quiz: one or several correct option indexes */
  questions: { q: string; options: string[]; answer: number | number[] }[];
  /** migration 010: wheel segments / gift boxes / scratch prizes ('none' = no prize) */
  prizes?: GamePrize[];
  drawn_at?: string | null;
  created_at: string;
}

export interface GamePrize {
  label: string;
  type: RewardType | 'none';
  value: number;
}

export interface StoreProduct {
  id: string;
  branch_id: string | null;
  name: string;
  description: string | null;
  price_dh: number;
  points_price: number;
  is_active: boolean;
  sort_order: number;
}

export interface Transaction {
  id: string;
  branch_id: string;
  barber_id: string;
  ticket_id: string | null;
  client_name: string | null;
  service_ids: string[];
  offer_id: string | null;
  description: string | null;
  expected_price: number;
  final_price: number;
  /** migration 013: credit ("نوار") – not collected until settled */
  is_credit?: boolean;
  credit_settled_at?: string | null;
  commission_rate: number;
  commission_amount: number;
  shop_share_amount: number;
  baksheesh_amount: number;
  /** Hidden owner bonus folded into the barber payout (never shown to barbers). */
  bonus_amount: number;
  discrepancy_type: 'none' | 'decrease' | 'increase';
  discrepancy_reason: string | null;
  business_date: string;
  created_at: string;
}

export interface PriceLog {
  id: string;
  transaction_id: string;
  branch_id: string;
  barber_id: string;
  old_price: number;
  new_price: number;
  old_baksheesh: number;
  new_baksheesh: number;
  reason: string | null;
  edited_by: string;
  business_date?: string;
  created_at: string;
}

export interface ShopExpense {
  id: string;
  branch_id: string;
  barber_id: string | null;
  description: string;
  category: string;
  amount: number;
  paid_by: 'shop_cash' | 'barber_pocket' | 'owner';
  reimbursed: boolean;
  /** 'owner' | 'barber' – who entered it (migration 007). */
  created_by?: string;
  /** migration 014: an expense for ALL salons (merged expenses) */
  is_shared?: boolean;
  /** Soft delete (migration 007): shown faded in logs, never counted. */
  deleted_at?: string | null;
  expense_date: string;
  created_at: string;
}

export interface WalletAdjustment {
  id: string;
  barber_id: string;
  branch_id: string;
  type: string;
  amount: number;
  savings_delta: number;
  balance_after: number;
  reason: string | null;
  note: string | null;
  created_by: string;
  business_date: string;
  created_at: string;
}

export interface MonthlyArchive {
  id: string;
  branch_id: string;
  year: number;
  month: number;
  transactions_count: number;
  total_revenue: number;
  total_commission: number;
  total_shop_share: number;
  total_baksheesh: number;
  total_bonus?: number;
  total_expenses: number;
  net_profit: number;
  barber_breakdown: { barber_id: string; display_name: string; count: number; revenue: number; commission: number; baksheesh: number }[];
  archived_at: string;
}

/** A time block on a barber's day (epoch ms). */
export interface Block {
  start: number;
  end: number;
  kind: 'break' | 'away';
  label: string;
}

/** Anonymous timeline entry shown to clients (no names). */
export interface PublicQueueItem {
  id: string;
  number: number;
  status: TicketStatus;
  startAt: number;
  endAt: number;
  earlyAt: number;
  duration: number;
  isBooking: boolean;
  isWalkIn: boolean;
  beyondClosing: boolean;
}

export interface PublicBarberDay {
  id: string;
  display_name: string;
  chair_number: number;
  chair_status: ChairStatus;
  available: boolean;
  waitingCount: number;
  nextFreeAt: number;
  openAt: number;
  closeAt: number;
  queue: PublicQueueItem[];
  blocks: Block[];
  /** last instant a new client can still start today */
  lastIntakeAt?: number;
  acceptingToday: boolean;
}
