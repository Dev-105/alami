'use client';
import type { Lang } from '@/config/alami.config';
import { alamiConfig } from '@/config/alami.config';
import type { AdminData } from '@/components/admin/shared';
import type { QueueTicket, ShopExpense, Transaction, WalletAdjustment } from './types';
import { apiGet, apiPost } from './api';
import { addDays, fmtTime, localDate } from './time';

/**
 * Dashboard-style Excel report (exceljs, loaded on demand):
 *   1. الملخص          – executive summary (+ per branch / per day when relevant)
 *   2. الحلاقة          – per-barber breakdown incl. hidden bonus and ledger (البصام) movements
 *   3. الطابور والخدمات – every ticket of the period with status + amount paid
 *   4. المصاريف والبصام – expenses, bills and wallet adjustments
 * File name carries the report date; the day(s) are then marked as downloaded.
 */

interface DetailReport {
  transactions: Transaction[];
  expenses: ShopExpense[];
  walletAdjustments: WalletAdjustment[];
  tickets?: QueueTicket[];
  bonusPools?: { barber_id: string; pool_date: string; total_amount: number; distributed_amount: number }[];
}

type L = Record<Lang, string>;
const T = {
  title: { darja: 'تقرير النوبة', ar: 'تقرير النوبة' },
  scope: { darja: 'الصالون', ar: 'الفرع' },
  all: { darja: 'كاع الصالونات', ar: 'جميع الفروع' },
  generated: { darja: 'تصاوب فـ', ar: 'أُنشئ في' },
  kpis: { darja: 'الملخص', ar: 'الملخص التنفيذي' },
  metric: { darja: 'المؤشر', ar: 'المؤشر' },
  value: { darja: 'القيمة', ar: 'القيمة' },
  done: { darja: 'الخدمات اللي سالاو', ar: 'الخدمات المنجزة' },
  cancelled: { darja: 'النوبات الملغية', ar: 'الأدوار الملغاة' },
  expired: { darja: 'سالات المهلة (ما جاوش)', ar: 'انتهت المهلة (لم يحضروا)' },
  open: { darja: 'مازال فالطابور', ar: 'ما زال في الدور' },
  revenue: { darja: 'المدخول الإجمالي', ar: 'الإيرادات الإجمالية' },
  commission: { darja: 'كوميسيون الحلاقة', ar: 'عمولات الحلاقين' },
  bonus: { darja: 'الزيادة المخفية', ar: 'المكافأة المخفية' },
  shop: { darja: 'حصة المحل', ar: 'حصة المحل' },
  opex: { darja: 'مصاريف يومية (زنقة…)', ar: 'مصاريف يومية' },
  bills: { darja: 'فواتير (كرا، ما، ضو…)', ar: 'فواتير (إيجار، ماء، كهرباء…)' },
  expenses: { darja: 'مجموع المصاريف', ar: 'مجموع المصاريف' },
  net: { darja: 'صافي الربح', ar: 'صافي الربح' },
  byBranch: { darja: 'على حساب الصالون', ar: 'حسب الفرع' },
  byDay: { darja: 'على حساب النهار', ar: 'حسب اليوم' },
  barbers: { darja: 'الحلاقة', ar: 'الحلاقون' },
  queue: { darja: 'الطابور والخدمات', ar: 'سجل الدور والخدمات' },
  money: { darja: 'المصاريف والبصام', ar: 'المصاريف والمحفظة' },
  barber: { darja: 'الحلاق', ar: 'الحلاق' },
  branch: { darja: 'الصالون', ar: 'الفرع' },
  services: { darja: 'عدد الخدمات', ar: 'عدد الخدمات' },
  payout: { darja: 'ليه (كوميسيون + زيادة)', ar: 'المستحق (عمولة + مكافأة)' },
  deductions: { darja: 'ناقص', ar: 'خصومات' },
  paid: { darja: 'تخلص', ar: 'مدفوعات' },
  otherAdj: { darja: 'حركات أخرى', ar: 'حركات أخرى' },
  balance: { darja: 'الصولد دابا', ar: 'الرصيد الحالي' },
  total: { darja: 'المجموع', ar: 'المجموع' },
  date: { darja: 'التاريخ', ar: 'التاريخ' },
  time: { darja: 'الوقت', ar: 'الوقت' },
  number: { darja: 'النوبة', ar: 'الرقم' },
  code: { darja: 'الكود', ar: 'الرمز' },
  client: { darja: 'الكليان', ar: 'الزبون' },
  type: { darja: 'النوع', ar: 'النوع' },
  service: { darja: 'الخدمة', ar: 'الخدمة' },
  status: { darja: 'الحالة', ar: 'الحالة' },
  expected: { darja: 'المتوقع', ar: 'المتوقع' },
  amountPaid: { darja: 'تخلص', ar: 'المدفوع' },
  note: { darja: 'ملاحظة', ar: 'ملاحظة' },
  category: { darja: 'النوع / السبب', ar: 'الفئة / السبب' },
  description: { darja: 'الوصف', ar: 'الوصف' },
  paidBy: { darja: 'شكون خلص', ar: 'الدافع' },
  amount: { darja: 'المبلغ', ar: 'المبلغ' },
  online: { darja: 'أونلاين', ar: 'عبر التطبيق' },
  walkIn: { darja: 'حاضر', ar: 'حضوري' },
  bookingT: { darja: 'حجز', ar: 'حجز' },
  expense: { darja: 'مصروف', ar: 'مصروف' },
  bill: { darja: 'فاتورة', ar: 'فاتورة' },
  ledger: { darja: 'البصام', ar: 'المحفظة' },
} satisfies Record<string, L>;

const STATUS: Record<string, L> = {
  done: { darja: 'سالات', ar: 'منجزة' },
  cancelled: { darja: 'تلغات', ar: 'ملغاة' },
  no_show: { darja: 'سالات المهلة', ar: 'انتهت المهلة' },
  waiting: { darja: 'مستني', ar: 'في الانتظار' },
  called: { darja: 'تعيط عليه', ar: 'مُستدعى' },
  in_service: { darja: 'كيتحسن', ar: 'قيد الخدمة' },
};
const ADJ: Record<string, L> = {
  deduction: { darja: 'ناقص', ar: 'خصم' },
  full_payout: { darja: 'خلاص كامل', ar: 'تسوية كاملة' },
  partial_payout: { darja: 'خلاص جزئي', ar: 'دفعة جزئية' },
  rollover_save: { darja: 'ادخار', ar: 'ادخار' },
  rollover_release: { darja: 'خروج من المدخر', ar: 'سحب من المدخرات' },
  bonus: { darja: 'زيادة', ar: 'مكافأة' },
  reimbursement: { darja: 'ترجاع مصروف', ar: 'تعويض مصروف' },
  price_edit: { darja: 'تبديل الثمن', ar: 'تعديل السعر' },
  credit_hold: { darja: 'نوار (محبوس)', ar: 'دين (محجوز)' },
  credit_paid: { darja: 'نوار تخلص', ar: 'دين مسدَّد' },
  late_hold: { darja: 'تعطل (كيرجع)', ar: 'تأخر (يُعاد)' },
  late_refund: { darja: 'رجوع ديال التعطال', ar: 'إعادة مبلغ التأخر' },
  early_bonus: { darja: 'جا بكري', ar: 'حضور مبكر' },
  transfer_out: { darja: 'تحويل لحلاق', ar: 'تحويل إلى حلاق' },
  transfer_in: { darja: 'تحويل من حلاق', ar: 'تحويل من حلاق' },
  owner_handover: { darja: 'تسليم رصيد', ar: 'تسليم رصيد' },
  handover_return: { darja: 'رجوع الرصيد', ar: 'إعادة الرصيد' },
};
/** money leaving the barber's balance as cash (a balance handed over / sent back included) */
const PAYOUTS: string[] = ['full_payout', 'partial_payout', 'owner_handover', 'handover_return'];
const PAID_BY: Record<string, L> = {
  shop_cash: { darja: 'الكاسة', ar: 'صندوق المحل' },
  barber_pocket: { darja: 'جيب الحلاق', ar: 'جيب الحلاق' },
  owner: { darja: 'مول الشي', ar: 'المالك' },
};

const MONEY = '#,##0.00 "DH";[Red]-#,##0.00 "DH"';
const INT = '0';
const AMBER = 'FFF59E0B';
const AMBER_SOFT = 'FFFEF3C7';
const DARK = 'FF18181B';

type Fmt = 'money' | 'int' | 'text';
interface Col {
  header: string;
  width: number;
  fmt?: Fmt;
}

const n = (v: unknown) => Math.round(Number(v || 0) * 100) / 100;
const sumBy = <X,>(arr: X[], f: (x: X) => number) => n(arr.reduce((a, x) => a + Number(f(x) || 0), 0));

export function reportFileName(from: string, to: string, branchSlug?: string) {
  return `Alami_Noba_${from === to ? from : `${from}_${to}`}${branchSlug ? `_${branchSlug}` : ''}.xlsx`;
}

function daysBetween(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 62; d = addDays(d, 1)) out.push(d);
  return out;
}

export async function downloadReport(opts: { data: AdminData; from: string; to: string; branchId?: string; lang: Lang }) {
  const { data, from, to, branchId, lang } = opts;
  const L = (k: keyof typeof T) => T[k][lang];
  const r = await apiGet<DetailReport>(`/api/admin/report?detail=1&from=${from}&to=${to}${branchId ? `&branchId=${branchId}` : ''}`);
  const ExcelJS = (await import('exceljs')).default;

  const barberName = Object.fromEntries(data.barbers.map((b) => [b.id, b.display_name]));
  const branchName = Object.fromEntries(data.branches.map((b) => [b.id, b.name]));
  const serviceName = Object.fromEntries(data.services.map((s) => [s.id, lang === 'ar' ? s.name_ar : s.name_darja]));
  const branch = branchId ? data.branches.find((b) => b.id === branchId) : undefined;
  const bills = alamiConfig.expenses.billCategories as readonly string[];
  const tickets = r.tickets ?? [];
  const txByTicket = new Map(r.transactions.filter((x) => x.ticket_id).map((x) => [x.ticket_id!, x]));

  // ---------------------------------------------------------------- figures
  const revenue = sumBy(r.transactions, (x) => x.final_price);
  const commission = sumBy(r.transactions, (x) => x.commission_amount);
  const bonus = sumBy(r.transactions, (x) => x.bonus_amount ?? 0);
  const shop = sumBy(r.transactions, (x) => x.shop_share_amount);
  const billTotal = sumBy(r.expenses.filter((e) => bills.includes(e.category)), (e) => e.amount);
  const opexTotal = sumBy(r.expenses.filter((e) => !bills.includes(e.category)), (e) => e.amount);
  const expTotal = n(billTotal + opexTotal);
  const net = n(shop - bonus - expTotal);

  // ---------------------------------------------------------------- workbook
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Alami · النوبة';
  wb.created = new Date();

  const newSheet = (name: string, frozenRow = 0) =>
    wb.addWorksheet(name, { views: [{ rightToLeft: true, state: frozenRow ? 'frozen' : 'normal', ySplit: frozenRow, xSplit: 0 }] });

  /** Section: title row + header row + data rows (+ optional totals). Returns next free row. */
  const table = (
    ws: import('exceljs').Worksheet,
    startRow: number,
    title: string | null,
    cols: Col[],
    rows: (string | number | null)[][],
    totals?: (string | number | null)[],
    filter = false,
  ) => {
    let row = startRow;
    cols.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      col.width = Math.max(col.width ?? 0, c.width);
    });
    if (title) {
      ws.mergeCells(row, 1, row, cols.length);
      const cell = ws.getCell(row, 1);
      cell.value = title;
      cell.font = { bold: true, size: 13, color: { argb: DARK } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AMBER_SOFT } };
      cell.alignment = { horizontal: 'right', vertical: 'middle' };
      ws.getRow(row).height = 22;
      row++;
    }
    const head = ws.getRow(row);
    cols.forEach((c, i) => {
      const cell = head.getCell(i + 1);
      cell.value = c.header;
      cell.font = { bold: true, color: { argb: DARK } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AMBER } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = { bottom: { style: 'medium', color: { argb: DARK } } };
    });
    head.height = 20;
    const headRow = row;
    row++;
    for (const values of rows) {
      const wr = ws.getRow(row);
      values.forEach((v, i) => {
        const cell = wr.getCell(i + 1);
        cell.value = v as never;
        const f = cols[i]?.fmt;
        if (f === 'money') cell.numFmt = MONEY;
        if (f === 'int') cell.numFmt = INT;
        cell.alignment = { horizontal: f === 'text' || !f ? 'right' : 'center', vertical: 'middle' };
        cell.border = { bottom: { style: 'hair', color: { argb: 'FFD4D4D8' } } };
      });
      row++;
    }
    if (filter && rows.length) ws.autoFilter = { from: { row: headRow, column: 1 }, to: { row: row - 1, column: cols.length } };
    if (totals) {
      const tr = ws.getRow(row);
      totals.forEach((v, i) => {
        const cell = tr.getCell(i + 1);
        cell.value = v as never;
        cell.font = { bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F4F5' } };
        cell.border = { top: { style: 'medium', color: { argb: DARK } } };
        if (cols[i]?.fmt === 'money') cell.numFmt = MONEY;
        if (cols[i]?.fmt === 'int') cell.numFmt = INT;
        cell.alignment = { horizontal: cols[i]?.fmt && cols[i].fmt !== 'text' ? 'center' : 'right' };
      });
      row++;
    }
    return row + 1;
  };

  // ---------------------------------------------------------------- 1. summary
  {
    const ws = newSheet(L('kpis'));
    ws.mergeCells(1, 1, 1, 5);
    const t = ws.getCell(1, 1);
    t.value = `Alami · النوبة — ${L('title')} ${from === to ? from : `${from} → ${to}`}`;
    t.font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
    t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: DARK } };
    t.alignment = { horizontal: 'right', vertical: 'middle' };
    ws.getRow(1).height = 30;
    ws.mergeCells(2, 1, 2, 5);
    const s = ws.getCell(2, 1);
    s.value = `${L('scope')}: ${branch ? branch.name : L('all')} · ${L('generated')} ${localDate()} ${fmtTime(Date.now())}`;
    s.font = { italic: true, color: { argb: 'FF71717A' } };
    s.alignment = { horizontal: 'right' };

    const statusCount = (st: string) => tickets.filter((x) => x.status === st).length;
    let row = table(
      ws,
      4,
      L('kpis'),
      [
        { header: L('metric'), width: 34, fmt: 'text' },
        { header: L('value'), width: 20 },
      ],
      [
        [L('done'), r.transactions.length],
        [L('cancelled'), statusCount('cancelled')],
        [L('expired'), statusCount('no_show')],
        [L('open'), tickets.filter((x) => ['waiting', 'called', 'in_service'].includes(x.status)).length],
        [L('revenue'), revenue],
        [L('commission'), commission],
        [L('bonus'), bonus],
        [L('shop'), shop],
        [L('opex'), opexTotal],
        [L('bills'), billTotal],
        [L('expenses'), expTotal],
        [L('net'), net],
      ],
    );
    // number formats per KPI row (counts vs DH)
    for (let i = 0; i < 12; i++) ws.getCell(6 + i, 2).numFmt = i < 4 ? INT : MONEY;
    const netCell = ws.getCell(17, 2);
    netCell.font = { bold: true, size: 13, color: { argb: net < 0 ? 'FFDC2626' : 'FF059669' } };
    ws.getCell(17, 1).font = { bold: true, size: 13 };

    // per branch (only when several branches are in scope)
    const branchIds = [...new Set([...r.transactions.map((x) => x.branch_id), ...r.expenses.map((x) => x.branch_id)])];
    if (!branchId && branchIds.length > 1) {
      const rows = branchIds.map((b) => {
        const tx = r.transactions.filter((x) => x.branch_id === b);
        const ex = r.expenses.filter((x) => x.branch_id === b);
        const sh = sumBy(tx, (x) => x.shop_share_amount);
        const bo = sumBy(tx, (x) => x.bonus_amount ?? 0);
        const e = sumBy(ex, (x) => x.amount);
        return [branchName[b] ?? b, tx.length, sumBy(tx, (x) => x.final_price), sh, bo, e, n(sh - bo - e)];
      });
      row = table(
        ws,
        row,
        L('byBranch'),
        [
          { header: L('branch'), width: 34, fmt: 'text' },
          { header: L('services'), width: 20, fmt: 'int' },
          { header: L('revenue'), width: 18, fmt: 'money' },
          { header: L('shop'), width: 18, fmt: 'money' },
          { header: L('bonus'), width: 18, fmt: 'money' },
          { header: L('expenses'), width: 18, fmt: 'money' },
          { header: L('net'), width: 18, fmt: 'money' },
        ],
        rows,
        [L('total'), r.transactions.length, revenue, shop, bonus, expTotal, net],
      );
    }
    // per day (only for multi-day reports)
    if (from !== to) {
      const rows = daysBetween(from, to).map((d) => {
        const tx = r.transactions.filter((x) => x.business_date === d);
        const ex = r.expenses.filter((x) => x.expense_date === d);
        const sh = sumBy(tx, (x) => x.shop_share_amount);
        const bo = sumBy(tx, (x) => x.bonus_amount ?? 0);
        const e = sumBy(ex, (x) => x.amount);
        return [d, tx.length, sumBy(tx, (x) => x.final_price), sh, n(sh - bo - e)];
      });
      table(
        ws,
        row,
        L('byDay'),
        [
          { header: L('date'), width: 34, fmt: 'text' },
          { header: L('services'), width: 20, fmt: 'int' },
          { header: L('revenue'), width: 18, fmt: 'money' },
          { header: L('shop'), width: 18, fmt: 'money' },
          { header: L('net'), width: 18, fmt: 'money' },
        ],
        rows,
        [L('total'), r.transactions.length, revenue, shop, net],
      );
    }
  }

  // ---------------------------------------------------------------- 2. per barber
  {
    const ws = newSheet(L('barbers'), 1);
    const ids = [...new Set([...r.transactions.map((x) => x.barber_id), ...r.walletAdjustments.map((x) => x.barber_id)])];
    const rows = ids.map((id) => {
      const tx = r.transactions.filter((x) => x.barber_id === id);
      const adj = r.walletAdjustments.filter((x) => x.barber_id === id);
      const c = sumBy(tx, (x) => x.commission_amount);
      const b = sumBy(tx, (x) => x.bonus_amount ?? 0);
      const ded = Math.abs(sumBy(adj.filter((a) => a.type === 'deduction'), (a) => a.amount));
      const pay = Math.abs(sumBy(adj.filter((a) => PAYOUTS.includes(a.type)), (a) => a.amount));
      const other = sumBy(adj.filter((a) => !['commission', 'deduction', ...PAYOUTS].includes(a.type)), (a) => a.amount);
      const current = data.barbers.find((x) => x.id === id)?.wallet_balance ?? null;
      const br = data.barbers.find((x) => x.id === id)?.branch_id;
      return [barberName[id] ?? id, br ? branchName[br] : '', tx.length, sumBy(tx, (x) => x.final_price), c, b, n(c + b), ded, pay, other, current === null ? null : n(current)];
    });
    rows.sort((a, b) => Number(b[3]) - Number(a[3]));
    const col = (i: number) => sumBy(rows, (x) => Number(x[i] ?? 0));
    table(
      ws,
      1,
      null,
      [
        { header: L('barber'), width: 18, fmt: 'text' },
        { header: L('branch'), width: 18, fmt: 'text' },
        { header: L('services'), width: 12, fmt: 'int' },
        { header: L('revenue'), width: 16, fmt: 'money' },
        { header: L('commission'), width: 16, fmt: 'money' },
        { header: L('bonus'), width: 16, fmt: 'money' },
        { header: L('payout'), width: 20, fmt: 'money' },
        { header: L('deductions'), width: 14, fmt: 'money' },
        { header: L('paid'), width: 14, fmt: 'money' },
        { header: L('otherAdj'), width: 14, fmt: 'money' },
        { header: L('balance'), width: 16, fmt: 'money' },
      ],
      rows,
      [L('total'), '', col(2), col(3), col(4), col(5), col(6), col(7), col(8), col(9), null],
      true,
    );
  }

  // ---------------------------------------------------------------- 3. queue / transactions log
  {
    const ws = newSheet(L('queue'), 1);
    const rows: (string | number | null)[][] = tickets.map((tk) => {
      const tx = txByTicket.get(tk.id);
      const svc = tx?.description || tk.service_ids.map((s) => serviceName[s]).filter(Boolean).join(' + ');
      const type = tk.is_booking ? L('bookingT') : tk.is_walk_in ? L('walkIn') : L('online');
      return [
        tk.service_date,
        fmtTime(tk.finished_at ?? tk.started_at ?? tk.created_at),
        tk.queue_number,
        tk.ticket_code,
        tk.client_name,
        barberName[tk.barber_id] ?? '',
        branchName[tk.branch_id] ?? '',
        type,
        svc,
        STATUS[tk.status]?.[lang] ?? tk.status,
        n(tk.expected_price),
        tx ? n(tx.final_price) : null,
        tx?.discrepancy_type && tx.discrepancy_type !== 'none' ? `${tx.discrepancy_type === 'decrease' ? '↓' : '↑'} ${tx.discrepancy_reason ?? ''}` : '',
      ];
    });
    // services recorded without a queue ticket
    for (const tx of r.transactions.filter((x) => !x.ticket_id || !tickets.some((t) => t.id === x.ticket_id))) {
      rows.push([tx.business_date, fmtTime(tx.created_at), null, '', tx.client_name ?? '', barberName[tx.barber_id] ?? '', branchName[tx.branch_id] ?? '', '', tx.description ?? '', STATUS.done[lang], n(tx.expected_price), n(tx.final_price), tx.discrepancy_reason ?? '']);
    }
    rows.sort((a, b) => `${a[0]} ${a[1]}`.localeCompare(`${b[0]} ${b[1]}`));
    table(
      ws,
      1,
      null,
      [
        { header: L('date'), width: 12, fmt: 'text' },
        { header: L('time'), width: 8, fmt: 'text' },
        { header: L('number'), width: 8, fmt: 'int' },
        { header: L('code'), width: 12, fmt: 'text' },
        { header: L('client'), width: 18, fmt: 'text' },
        { header: L('barber'), width: 14, fmt: 'text' },
        { header: L('branch'), width: 16, fmt: 'text' },
        { header: L('type'), width: 10, fmt: 'text' },
        { header: L('service'), width: 28, fmt: 'text' },
        { header: L('status'), width: 14, fmt: 'text' },
        { header: L('expected'), width: 14, fmt: 'money' },
        { header: L('amountPaid'), width: 14, fmt: 'money' },
        { header: L('note'), width: 24, fmt: 'text' },
      ],
      rows,
      [L('total'), '', null, '', '', '', '', '', '', '', sumBy(rows, (x) => Number(x[10] ?? 0)), revenue, ''],
      true,
    );
  }

  // ---------------------------------------------------------------- 4. expenses + wallet adjustments
  {
    const ws = newSheet(L('money'), 1);
    const catLabel = (c: string) =>
      ({
        supplies: lang === 'ar' ? 'مستلزمات' : 'سلعة',
        drinks: lang === 'ar' ? 'مشروبات' : 'ما و مشروبات',
        cleaning: lang === 'ar' ? 'تنظيف' : 'نقاوة',
        equipment: lang === 'ar' ? 'معدات' : 'ماتيريال',
        rent: lang === 'ar' ? 'الإيجار' : 'الكرا',
        water: lang === 'ar' ? 'الماء' : 'الما',
        electricity: lang === 'ar' ? 'الكهرباء' : 'الضو',
        internet: lang === 'ar' ? 'الإنترنت' : 'الأنترنيت',
        loyalty: 'هدايا النقاط',
        other: lang === 'ar' ? 'أخرى' : 'خرين',
      })[c] ?? c;
    const rows: (string | number | null)[][] = [
      ...r.expenses.map((e) => [
        e.expense_date,
        fmtTime(e.created_at),
        bills.includes(e.category) ? L('bill') : L('expense'),
        catLabel(e.category),
        e.description,
        e.barber_id ? barberName[e.barber_id] ?? '' : '',
        PAID_BY[e.paid_by]?.[lang] ?? e.paid_by,
        -n(e.amount),
      ]),
      ...r.walletAdjustments
        .filter((a) => a.type !== 'commission')
        .map((a) => [a.business_date, fmtTime(a.created_at), L('ledger'), ADJ[a.type]?.[lang] ?? a.type, a.reason ?? a.note ?? '', barberName[a.barber_id] ?? '', a.created_by, n(a.amount)]),
    ];
    rows.sort((a, b) => `${a[0]} ${a[1]}`.localeCompare(`${b[0]} ${b[1]}`));
    table(
      ws,
      1,
      null,
      [
        { header: L('date'), width: 12, fmt: 'text' },
        { header: L('time'), width: 8, fmt: 'text' },
        { header: L('type'), width: 12, fmt: 'text' },
        { header: L('category'), width: 18, fmt: 'text' },
        { header: L('description'), width: 30, fmt: 'text' },
        { header: L('barber'), width: 14, fmt: 'text' },
        { header: L('paidBy'), width: 14, fmt: 'text' },
        { header: L('amount'), width: 16, fmt: 'money' },
      ],
      rows,
      [L('total'), '', '', '', '', '', '', sumBy(rows, (x) => Number(x[7] ?? 0))],
      true,
    );
  }

  // ---------------------------------------------------------------- download + mark
  const fileName = reportFileName(from, to, branch?.slug);
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);

  await apiPost('/api/admin/exports', { dates: daysBetween(from, to), branchId: branchId || undefined, fileName }).catch(() => null);
  window.dispatchEvent(new Event('alami-exports-changed'));
  return { fileName };
}
