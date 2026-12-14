// Money rules (BUILD_SPEC §3G, §7 Invoices, FRONTEND_CONTRACT §2.7, ADR-005, Q5–Q7, Q25, Q26). Pure functions shared
// by the API and the web app. Every amount is integer paise; every rate is basis points (1800 = 18 %). Grovyn keeps
// records only: it never moves money, and GST/TDS text always says "Check with your CA".

export const INVOICE_KINDS = ['ADVANCE', 'BALANCE', 'FULL', 'OTHER'] as const;
export type InvoiceKind = (typeof INVOICE_KINDS)[number];
export const INVOICE_STATUSES = ['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
/** What the list shows (WS `iSt`): Paid, Overdue, Part-paid, Due, plus Draft and Void. Derived, never stored. */
export const INVOICE_DISPLAY_STATUSES = ['DRAFT', 'DUE', 'PART_PAID', 'OVERDUE', 'PAID', 'VOID'] as const;
export type InvoiceDisplayCode = (typeof INVOICE_DISPLAY_STATUSES)[number];
export const INVOICE_DISPLAY_LABELS: Record<InvoiceDisplayCode, string> = {
  DRAFT: 'Draft',
  DUE: 'Due',
  PART_PAID: 'Part-paid',
  OVERDUE: 'Overdue',
  PAID: 'Paid',
  VOID: 'Void',
};
export const GST_TYPES = ['NONE', 'CGST_SGST', 'IGST'] as const;
export type GstType = (typeof GST_TYPES)[number];
export const PAYMENT_METHODS = ['UPI', 'BANK_TRANSFER', 'CASH', 'CHEQUE', 'OTHER'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  UPI: 'UPI',
  BANK_TRANSFER: 'Bank transfer',
  CASH: 'Cash',
  CHEQUE: 'Cheque',
  OTHER: 'Other',
};
export const REMINDER_CHANNELS = ['IN_APP', 'EMAIL_TO_CREATOR', 'COPIED'] as const;
export type ReminderChannel = (typeof REMINDER_CHANNELS)[number];
/** Reminders the creator schedules for themself (COPIED is only logged). */
export const SCHEDULED_REMINDER_CHANNELS = ['IN_APP', 'EMAIL_TO_CREATOR'] as const;

export const MAX_GST_RATE_BP = 2800;
export const MAX_TDS_RATE_BP = 3000;
export const MAX_INVOICE_LINES = 50;

export const MONEY_HELP = {
  gst: 'GST depends on your registration and where the client is. Check with your CA.',
  tds: 'TDS is deducted by the client and depends on their rules. Check with your CA.',
  balance: 'Balance is what you should receive after any TDS. Check GST and TDS with your CA.',
  records: 'Grovyn keeps your records. It does not move money.',
  payTo: (name: string) => `Payment goes directly to ${name}. Grovyn does not process payments.`,
} as const;

// ---------------------------------------------------------------------------------------------------------------
// Arithmetic

/** n / d rounded half up, for n ≥ 0 and d > 0 integers (paise rounding). */
export function roundDiv(n: number, d: number): number {
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d) || n < 0 || d <= 0) throw new RangeError('roundDiv');
  return Math.floor((2 * n + d) / (2 * d));
}

/** The amount in `pct` percent of `paise`, rounded half up (WS `Math.round(fee·adv/100)`). */
export const percentOf = (paise: number, pct: number): number => roundDiv(paise * pct, 100);

// ---------------------------------------------------------------------------------------------------------------
// Indian financial year and invoice numbers (Q6)

/** Indian financial year (April–March) of a calendar date, e.g. 2027-03-31 → "2026-27", 2027-04-01 → "2027-28". */
export function indianFy(isoDate: string): string {
  const y = Number(isoDate.slice(0, 4));
  const m = Number(isoDate.slice(5, 7));
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** First and last day of a financial year ("2026-27" → 2026-04-01 … 2027-03-31). */
export function fyRange(fy: string): { from: string; to: string } {
  const start = Number(fy.slice(0, 4));
  return { from: `${start}-04-01`, to: `${start + 1}-03-31` };
}

/** `{prefix}{FY}/{seq}` with at least four digits, e.g. INV-2026-27/0001 (Q6). */
export const invoiceNumber = (prefix: string, fy: string, seq: number): string =>
  `${prefix}${fy}/${String(seq).padStart(4, '0')}`;

// ---------------------------------------------------------------------------------------------------------------
// GST and totals

/**
 * Default GST split: no GST at rate 0; IGST when both states are known and differ; otherwise CGST + SGST (a supply
 * inside the creator's state, the common case). The creator may override it (§7).
 */
export function defaultGstType(creatorState: string | null, clientState: string | null, rateBp: number): GstType {
  if (rateBp <= 0) return 'NONE';
  if (creatorState && clientState && creatorState !== clientState) return 'IGST';
  return 'CGST_SGST';
}

export interface LineInput {
  quantity: number;
  unitPricePaise: number;
}
export interface InvoiceTotals {
  subtotalPaise: number;
  gstRateBp: number;
  gstType: GstType;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
}

/**
 * Totals, always computed on the server (§7). CGST and SGST are each half the rate on the subtotal, rounded half up,
 * so they are always equal; IGST is the full rate. A rate of 0 or a NONE split means no GST.
 */
export function invoiceTotals(lines: readonly LineInput[], gstRateBp: number, gstType: GstType): InvoiceTotals {
  const subtotalPaise = lines.reduce((s, l) => s + l.quantity * l.unitPricePaise, 0);
  if (gstRateBp <= 0 || gstType === 'NONE')
    return {
      subtotalPaise,
      gstRateBp: 0,
      gstType: 'NONE',
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalPaise: subtotalPaise,
    };
  if (gstType === 'IGST') {
    const igstPaise = roundDiv(subtotalPaise * gstRateBp, 10_000);
    return {
      subtotalPaise,
      gstRateBp,
      gstType,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise,
      totalPaise: subtotalPaise + igstPaise,
    };
  }
  const half = roundDiv(subtotalPaise * gstRateBp, 20_000);
  return {
    subtotalPaise,
    gstRateBp,
    gstType,
    cgstPaise: half,
    sgstPaise: half,
    igstPaise: 0,
    totalPaise: subtotalPaise + 2 * half,
  };
}

/** TDS the client is expected to deduct: the rate on the amount before GST (WS L437, Q5). */
export const expectedTds = (subtotalPaise: number, tdsRateBp: number): number =>
  tdsRateBp > 0 ? roundDiv(subtotalPaise * tdsRateBp, 10_000) : 0;

// ---------------------------------------------------------------------------------------------------------------
// Payments and balance (ADR-005, Q26)

export interface PaymentLike {
  amountPaise: number;
  tdsDeductedPaise: number;
}

/** Balance = total − Σ received − Σ TDS deducted. Never below zero for a valid invoice (payments are capped). */
export const balanceAfterPayments = (totalPaise: number, payments: readonly PaymentLike[]): number =>
  totalPaise - payments.reduce((s, p) => s + p.amountPaise + p.tdsDeductedPaise, 0);

/** Stored status after the payments change (recomputed in the same transaction as every payment write, §7). */
export function statusAfterPayments(
  totalPaise: number,
  payments: readonly PaymentLike[]
): 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' {
  if (balanceAfterPayments(totalPaise, payments) <= 0) return 'PAID';
  return payments.length ? 'PARTIALLY_PAID' : 'ISSUED';
}

/** Overdue is derived (due date before today in the creator's timezone, balance left), never stored (§7). */
export function displayStatus(
  status: InvoiceStatus,
  dueDate: string,
  balancePaise: number,
  today: string
): InvoiceDisplayCode {
  if (status === 'DRAFT' || status === 'VOID') return status;
  if (status === 'PAID' || balancePaise <= 0) return 'PAID';
  if (dueDate < today) return 'OVERDUE';
  return status === 'PARTIALLY_PAID' ? 'PART_PAID' : 'DUE';
}

/**
 * TDS to record with a payment when the creator does not say (Q26): what is still expected, but never so much that
 * amount + TDS passes the balance.
 */
export function defaultPaymentTds(
  expectedTdsPaise: number,
  tdsSoFarPaise: number,
  balancePaise: number,
  amountPaise: number
): number {
  return Math.max(0, Math.min(expectedTdsPaise - tdsSoFarPaise, balancePaise - amountPaise));
}

/** What is still to be invoiced on a collaboration (WS L334): fee − Σ subtotals of its non-void invoices. */
export const uninvoicedPaise = (feePaise: number, invoicedSubtotalPaise: number, cancelled: boolean): number =>
  cancelled ? 0 : Math.max(0, feePaise - invoicedSubtotalPaise);

// ---------------------------------------------------------------------------------------------------------------
// Text

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "14 Dec 2026" from 'YYYY-MM-DD', independent of the server locale. */
export const formatIsoDate = (isoDate: string): string =>
  `${Number(isoDate.slice(8, 10))} ${MONTHS[Number(isoDate.slice(5, 7)) - 1]} ${isoDate.slice(0, 4)}`;

/** Indian grouping (12,34,567) of a non-negative integer, independent of the server locale. */
function groupIndian(n: number): string {
  const s = String(Math.trunc(Math.abs(n)));
  if (s.length <= 3) return s;
  const last = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last}`;
}

/** "₹12,500" or "₹12,500.50" from paise. */
export function formatPaise(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const rest = abs % 100;
  return `${sign}₹${groupIndian(rupees)}${rest ? '.' + String(rest).padStart(2, '0') : ''}`;
}

/** The payment reminder the creator copies and sends themself (WS L1206). Grovyn never sends it to the brand. */
export function reminderText(v: {
  client: string;
  number: string;
  balancePaise: number;
  dueDate: string;
  overdue: boolean;
  upiId: string | null;
}): string {
  const amount = formatPaise(v.balancePaise);
  const due = formatIsoDate(v.dueDate);
  return (
    `Hi ${v.client} team, ` +
    (v.overdue
      ? `a gentle reminder that invoice ${v.number} for ${amount} was due on ${due}.`
      : `a reminder that invoice ${v.number} for ${amount} is due on ${due}.`) +
    (v.upiId ? ` You can pay by UPI to ${v.upiId}.` : '') +
    ' Please let me know if you need anything. Thank you!'
  );
}

/** UPI deep link for the balance (WS L1213). It only opens the payer's UPI app; Grovyn is not involved. */
export const upiLink = (v: { upiId: string; payeeName: string; amountPaise: number; number: string }): string =>
  `upi://pay?pa=${encodeURIComponent(v.upiId)}&pn=${encodeURIComponent(v.payeeName)}&am=${(v.amountPaise / 100).toFixed(2)}` +
  `&cu=INR&tn=${encodeURIComponent('Invoice ' + v.number)}`;

/** One CSV cell: quoted when needed, and a leading = + - @ tab or CR is neutralised against formula injection. */
export function csvCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Paise as a plain rupee number for CSV ("12500.50"). */
export const csvRupees = (paise: number): string => (paise / 100).toFixed(2);

// ---------------------------------------------------------------------------------------------------------------
// Payment-detail formats (FRONTEND_CONTRACT §5 Settings › Invoicing). Format checks only: never called "verified".

export const UPI_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;
export const ACCOUNT_RE = /^\d{9,18}$/;
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const GSTIN_RE = /^[0-9]{2}[A-Z0-9]{13}$/;
export const INVOICE_PREFIX_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,11}$/;

/** "XXXXXX1234": only the last four digits of an account number leave the server. */
export const maskAccount = (last4: string): string => `XXXXXX${last4}`;
