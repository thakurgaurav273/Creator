import { z } from 'zod';
import {
  ACCOUNT_RE,
  GST_TYPES,
  GSTIN_RE,
  IFSC_RE,
  INVOICE_DISPLAY_STATUSES,
  INVOICE_KINDS,
  INVOICE_PREFIX_RE,
  INVOICE_STATUSES,
  MAX_GST_RATE_BP,
  MAX_INVOICE_LINES,
  MAX_TDS_RATE_BP,
  PAN_RE,
  PAYMENT_METHODS,
  REMINDER_CHANNELS,
  SCHEDULED_REMINDER_CHANNELS,
  UPI_RE,
} from '../money-rules';
import { IsoDate, VersionField } from './profile';

// Money endpoints (BUILD_SPEC §3G, §8 Money; FRONTEND_CONTRACT §2.7, §5 Money and Settings › Invoicing). Everything
// here is private to the signed-in creator and never reaches a public endpoint. Amounts are paise (integer), rates
// basis points, calendar days 'YYYY-MM-DD'. Grovyn keeps records only; it never moves money.

const Paise = z.number().int().min(0).max(100_000_000_000);
const Timestamp = z.string();
const text = (max: number) => z.string().trim().max(max, `Use at most ${max} characters.`);
const required = (max: number, msg: string) => text(max).min(1, msg);
const optionalText = (max: number) =>
  text(max)
    .nullable()
    .optional()
    .transform((v) => (v === '' ? null : v));
/** Optional, nullable, '' → null, then a format check with the UI's message. */
const optionalFormat = (max: number, re: RegExp, msg: string, upper = false) =>
  z
    .string()
    .trim()
    .max(max, msg)
    .transform((v) => (upper ? v.toUpperCase() : v))
    .nullable()
    .optional()
    .transform((v) => (v === '' ? null : v))
    .refine((v) => v === null || v === undefined || re.test(v), msg);
const StateCode = z.string().regex(/^[0-9]{2}$/, 'Choose a state.');
const Limit = z.coerce.number().int().min(1).max(100).default(20);
const page = <T extends z.ZodType>(item: T, id: string) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() }).meta({ id });
const HelperText = z.object({ gst: z.string(), tds: z.string(), balance: z.string() });

// ---------------------------------------------------------------------------------------------------------------
// Invoices and payments

export const InvoiceLineDto = z
  .object({
    id: z.uuid(),
    position: z.number().int(),
    description: z.string(),
    quantity: z.number().int(),
    unitPricePaise: Paise,
    amountPaise: Paise,
  })
  .meta({ id: 'InvoiceLine' });

export const PaymentDto = z
  .object({
    id: z.uuid(),
    invoiceId: z.uuid(),
    amountPaise: Paise,
    tdsDeductedPaise: Paise,
    receivedOn: IsoDate,
    method: z.enum(PAYMENT_METHODS),
    reference: z.string().nullable(),
    notes: z.string().nullable(),
    createdAt: Timestamp,
  })
  .meta({ id: 'Payment' });

export const InvoiceDto = z
  .object({
    id: z.uuid(),
    /** Assigned when the invoice is issued (Q6: {prefix}{FY}/{seq}); null for a draft. */
    number: z.string().nullable(),
    kind: z.enum(INVOICE_KINDS),
    status: z.enum(INVOICE_STATUSES),
    /** Paid, Overdue, Part-paid, Due, Draft or Void: overdue is derived in the creator's timezone. */
    displayStatus: z.enum(INVOICE_DISPLAY_STATUSES),
    client: z.object({ brandId: z.uuid().nullable(), name: z.string() }),
    collaboration: z.object({ id: z.uuid(), title: z.string() }).nullable(),
    /** The first line's description (the list's "Invoice" column). */
    description: z.string(),
    issueDate: IsoDate.nullable(),
    dueDate: IsoDate,
    subtotalPaise: Paise,
    gstRateBp: z.number().int(),
    gstType: z.enum(GST_TYPES),
    cgstPaise: Paise,
    sgstPaise: Paise,
    igstPaise: Paise,
    totalPaise: Paise,
    tdsRateBp: z.number().int(),
    /** The TDS the client is expected to deduct, on the amount before GST (Q5). */
    expectedTdsPaise: Paise,
    receivedPaise: Paise,
    tdsDeductedPaise: Paise,
    /** total − received − TDS deducted. */
    balancePaise: Paise,
    lastRemindedAt: Timestamp.nullable(),
    version: z.number().int(),
    createdAt: Timestamp,
    updatedAt: Timestamp,
  })
  .meta({ id: 'Invoice' });
export const InvoiceDetail = InvoiceDto.extend({
  clientAddress: z.string().nullable(),
  clientGstin: z.string().nullable(),
  clientStateCode: z.string().nullable(),
  tdsSection: z.string().nullable(),
  notes: z.string().nullable(),
  issuedAt: Timestamp.nullable(),
  voidedAt: Timestamp.nullable(),
  voidReason: z.string().nullable(),
  lines: z.array(InvoiceLineDto),
  payments: z.array(PaymentDto),
  helperText: HelperText,
}).meta({ id: 'InvoiceDetail' });
export const InvoiceList = page(InvoiceDto, 'InvoiceList');
export const InvoiceListQuery = z.object({
  /** open: issued with a balance (due or overdue); overdue; paid; draft; void; all. */
  filter: z.enum(['open', 'overdue', 'paid', 'draft', 'void', 'all']).default('all'),
  collaborationId: z.uuid().optional(),
  brandId: z.uuid().optional(),
  limit: Limit,
  cursor: z.string().max(500).optional(),
});

const lineInput = z.object({
  description: required(300, 'Add a description.'),
  quantity: z.number().int().min(1).max(10_000).default(1),
  unitPricePaise: Paise.refine((v) => v >= 1, 'Add the amount.'),
});
const clientFields = {
  clientAddress: optionalText(500),
  clientGstin: optionalFormat(15, GSTIN_RE, 'GSTIN should be 15 characters.', true),
  clientStateCode: StateCode.nullable().optional(),
};
const amountFields = {
  lines: z.array(lineInput).min(1, 'Add the amount.').max(MAX_INVOICE_LINES, `Use at most ${MAX_INVOICE_LINES} lines.`),
  /** Default: 18 % when you are GST-registered, else no GST. */
  gstRateBp: z.number().int().min(0).max(MAX_GST_RATE_BP).optional(),
  /** Default: CGST + SGST in your state, IGST to another state (Check with your CA). */
  gstType: z.enum(GST_TYPES).optional(),
  tdsRateBp: z.number().int().min(0).max(MAX_TDS_RATE_BP).default(0),
  tdsSection: optionalText(20),
};

/** "New invoice" (WS invNew). By default it is created and issued in one request (Q25); Idempotency-Key required. */
export const InvoiceCreateRequest = z
  .object({
    brandId: z.uuid().nullable().optional(),
    /** "Other client": a client that is not one of your brands. */
    clientName: optionalText(120),
    collaborationId: z.uuid().nullable().optional(),
    kind: z.enum(INVOICE_KINDS).default('FULL'),
    ...amountFields,
    ...clientFields,
    /** Default: today + the collaboration's payment terms, else yours. */
    dueDate: IsoDate.optional(),
    notes: optionalText(2000),
    /** false keeps it as a draft without a number. */
    issueNow: z.boolean().default(true),
  })
  .refine((v) => !!v.brandId || !!v.clientName, {
    path: ['clientName'],
    message: 'Choose a client or type their name.',
  })
  .meta({ id: 'InvoiceCreateRequest' });

/** A draft can change anything; an issued invoice only its due date and notes (amounts are frozen, §7). */
export const InvoiceUpdateRequest = z
  .object({
    version: VersionField,
    brandId: z.uuid().nullable().optional(),
    clientName: optionalText(120),
    collaborationId: z.uuid().nullable().optional(),
    kind: z.enum(INVOICE_KINDS).optional(),
    lines: amountFields.lines.optional(),
    gstRateBp: amountFields.gstRateBp,
    gstType: amountFields.gstType,
    tdsRateBp: z.number().int().min(0).max(MAX_TDS_RATE_BP).optional(),
    tdsSection: optionalText(20),
    ...clientFields,
    dueDate: IsoDate.optional(),
    notes: optionalText(2000),
  })
  .meta({ id: 'InvoiceUpdateRequest' });
export const InvoiceIssueRequest = z.object({ version: VersionField }).meta({ id: 'InvoiceIssueRequest' });
export const InvoiceVoidRequest = z
  .object({ version: VersionField, reason: required(500, 'Say why this invoice is void.') })
  .meta({ id: 'InvoiceVoidRequest' });

/** "Record a payment" (WS recordPayment, Q26). Idempotency-Key required. */
export const PaymentCreateRequest = z
  .object({
    amountPaise: Paise,
    /** Default: the TDS still expected, without passing the balance. */
    tdsDeductedPaise: Paise.optional(),
    /** Default: today. Not in the future. */
    receivedOn: IsoDate.optional(),
    method: z.enum(PAYMENT_METHODS).default('UPI'),
    reference: optionalText(100),
    notes: optionalText(1000),
  })
  .refine((v) => v.amountPaise > 0 || (v.tdsDeductedPaise ?? 0) > 0, {
    path: ['amountPaise'],
    message: 'Add the amount received.',
  })
  .meta({ id: 'PaymentCreateRequest' });
export const PaymentCreateResponse = z
  .object({ payment: PaymentDto, invoice: InvoiceDetail })
  .meta({ id: 'PaymentCreateResponse' });
export const PaymentList = z.object({ items: z.array(PaymentDto) }).meta({ id: 'PaymentList' });

// ---------------------------------------------------------------------------------------------------------------
// Reminders

export const ReminderDto = z
  .object({
    id: z.uuid(),
    invoiceId: z.uuid(),
    invoiceNumber: z.string().nullable(),
    channel: z.enum(REMINDER_CHANNELS),
    remindAt: Timestamp,
    sentAt: Timestamp.nullable(),
    note: z.string().nullable(),
    createdAt: Timestamp,
  })
  .meta({ id: 'Reminder' });
export const ReminderList = page(ReminderDto, 'ReminderList');
export const ReminderListQuery = z.object({
  invoiceId: z.uuid().optional(),
  /** upcoming: scheduled and not yet due. */
  filter: z.enum(['upcoming', 'all']).default('upcoming'),
  limit: Limit,
  cursor: z.string().max(500).optional(),
});
export const ReminderTextResponse = z
  .object({
    text: z.string(),
    overdue: z.boolean(),
    lastRemindedAt: Timestamp.nullable(),
    /** Present when you have a UPI ID and there is a balance. */
    upiLink: z.string().nullable(),
    note: z.string(),
  })
  .meta({ id: 'ReminderTextResponse' });
/** Logs that the reminder text was copied (WS "logged on copy"). */
export const InvoiceReminderLogRequest = z
  .object({ channel: z.literal('COPIED') })
  .meta({ id: 'InvoiceReminderLogRequest' });
/** A reminder to yourself at a time: in Today (IN_APP) or by email to you (EMAIL_TO_CREATOR). */
export const ReminderCreateRequest = z
  .object({
    invoiceId: z.uuid(),
    channel: z.enum(SCHEDULED_REMINDER_CHANNELS).default('IN_APP'),
    remindAt: z.iso.datetime({ offset: true, message: 'Pick a date and time.' }),
    note: optionalText(500),
  })
  .meta({ id: 'ReminderCreateRequest' });
export const ReminderUpdateRequest = z
  .object({
    channel: z.enum(SCHEDULED_REMINDER_CHANNELS).optional(),
    remindAt: z.iso.datetime({ offset: true, message: 'Pick a date and time.' }).optional(),
    note: optionalText(500),
  })
  .meta({ id: 'ReminderUpdateRequest' });

// ---------------------------------------------------------------------------------------------------------------
// Expenses

export const ExpenseDto = z
  .object({
    id: z.uuid(),
    spentOn: IsoDate,
    description: z.string(),
    amountPaise: Paise,
    collaboration: z.object({ id: z.uuid(), title: z.string() }).nullable(),
    createdAt: Timestamp,
    updatedAt: Timestamp,
  })
  .meta({ id: 'Expense' });
export const ExpenseList = page(ExpenseDto, 'ExpenseList');
export const ExpenseListQuery = z.object({
  from: IsoDate.optional(),
  to: IsoDate.optional(),
  collaborationId: z.uuid().optional(),
  limit: Limit,
  cursor: z.string().max(500).optional(),
});
export const ExpenseCreateRequest = z
  .object({
    description: required(200, 'Add a description and amount.'),
    amountPaise: Paise.refine((v) => v >= 1, 'Add a description and amount.'),
    /** Default: today. */
    spentOn: IsoDate.optional(),
    collaborationId: z.uuid().nullable().optional(),
  })
  .meta({ id: 'ExpenseCreateRequest' });
export const ExpenseUpdateRequest = z
  .object({
    description: required(200, 'Add a description and amount.').optional(),
    amountPaise: Paise.refine((v) => v >= 1, 'Add a description and amount.').optional(),
    spentOn: IsoDate.optional(),
    collaborationId: z.uuid().nullable().optional(),
  })
  .meta({ id: 'ExpenseUpdateRequest' });

// ---------------------------------------------------------------------------------------------------------------
// Summaries, barter, export

export const MoneySummaryQuery = z.object({
  /** Default: the current Indian financial year. */
  from: IsoDate.optional(),
  to: IsoDate.optional(),
  groupBy: z.enum(['month', 'brand', 'status']).default('month'),
});
export const MoneySummary = z
  .object({
    today: IsoDate,
    from: IsoDate,
    to: IsoDate,
    /** The money strip and Money KPIs (WS moneyNow L465), as of today. */
    kpis: z.object({
      receivedThisMonthPaise: Paise,
      outstandingPaise: Paise,
      overduePaise: Paise,
      wonNotInvoicedPaise: Paise,
      barterReceivedPaise: Paise,
    }),
    /** Issued invoices dated in the period, payments received in it, expenses spent in it. */
    period: z.object({
      invoiceCount: z.number().int(),
      invoicedPaise: Paise,
      gstPaise: Paise,
      receivedPaise: Paise,
      tdsDeductedPaise: Paise,
      expensesPaise: Paise,
    }),
    groupBy: z.enum(['month', 'brand', 'status']),
    groups: z.array(
      z.object({
        key: z.string(),
        label: z.string(),
        count: z.number().int(),
        invoicedPaise: Paise,
        receivedPaise: Paise,
        balancePaise: Paise,
      })
    ),
    /** Any invoice, payment, expense or barter yet (the UI hides the money strip until then). */
    hasMoney: z.boolean(),
    helperText: z.string(),
  })
  .meta({ id: 'MoneySummary' });

export const BarterSummary = z
  .object({
    items: z.array(
      z.object({
        collaborationId: z.uuid(),
        collaborationTitle: z.string(),
        with: z.string(),
        item: z.string(),
        valuePaise: Paise,
        received: z.boolean(),
        receivedOn: IsoDate.nullable(),
      })
    ),
    totalPaise: Paise,
    receivedPaise: Paise,
    helperText: z.string(),
  })
  .meta({ id: 'BarterSummary' });

export const MoneyExportQuery = z.object({ from: IsoDate.optional(), to: IsoDate.optional() });

// ---------------------------------------------------------------------------------------------------------------
// Invoicing and payment details (Settings › Invoicing and payments). Private: never on a public endpoint (Q8).

export const PaymentDetailsDto = z
  .object({
    invoicePrefix: z.string(),
    payWithinDays: z.number().int(),
    gstRegistered: z.boolean(),
    businessName: z.string().nullable(),
    billingAddress: z.string().nullable(),
    gstStateCode: z.string().nullable(),
    pan: z.string().nullable(),
    gstin: z.string().nullable(),
    upiId: z.string().nullable(),
    accountHolder: z.string().nullable(),
    bankName: z.string().nullable(),
    /** Only the last four digits leave the server. */
    accountNumberMasked: z.string().nullable(),
    ifsc: z.string().nullable(),
    /** A UPI ID or a bank account is set (else the Money page shows the "Add your UPI ID…" banner). */
    hasPaymentMethod: z.boolean(),
    helperText: z.string(),
  })
  .meta({ id: 'PaymentDetails' });
export const PaymentDetailsPutRequest = z
  .object({
    invoicePrefix: z
      .string()
      .trim()
      .transform((v) => v || 'INV-')
      .refine((v) => INVOICE_PREFIX_RE.test(v), 'Use up to 12 letters, digits, - or _.')
      .default('INV-'),
    payWithinDays: z.number().int().min(0).max(365).default(15),
    gstRegistered: z.boolean().default(false),
    businessName: optionalText(120),
    billingAddress: optionalText(500),
    gstStateCode: StateCode.nullable().optional(),
    pan: optionalFormat(10, PAN_RE, 'PAN should look like ABCDE1234F.', true),
    gstin: optionalFormat(15, GSTIN_RE, 'GSTIN should be 15 characters.', true),
    upiId: optionalFormat(320, UPI_RE, 'That UPI ID does not look right. It should look like name@bank.'),
    accountHolder: optionalText(120),
    bankName: optionalText(120),
    /** Omit to keep the stored number; null to remove it. */
    accountNumber: z
      .string()
      .trim()
      .regex(ACCOUNT_RE, 'Account number should be 9 to 18 digits.')
      .nullable()
      .optional(),
    ifsc: optionalFormat(11, IFSC_RE, 'Add a valid 11-character IFSC for bank transfers.', true),
  })
  .meta({ id: 'PaymentDetailsPutRequest' });
