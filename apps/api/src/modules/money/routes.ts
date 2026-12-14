import {
  BarterSummary,
  ExpenseCreateRequest,
  ExpenseDto,
  ExpenseList,
  ExpenseListQuery,
  ExpenseUpdateRequest,
  InvoiceCreateRequest,
  InvoiceDetail,
  InvoiceIssueRequest,
  InvoiceList,
  InvoiceListQuery,
  InvoiceReminderLogRequest,
  InvoiceUpdateRequest,
  InvoiceVoidRequest,
  MoneyExportQuery,
  MoneySummary,
  MoneySummaryQuery,
  PaymentCreateRequest,
  PaymentCreateResponse,
  PaymentDetailsDto,
  PaymentDetailsPutRequest,
  PaymentList,
  ReminderCreateRequest,
  ReminderDto,
  ReminderList,
  ReminderListQuery,
  ReminderTextResponse,
  ReminderUpdateRequest,
} from '@grovyn/contracts';
import type { z } from 'zod';
import { creatorUserId, err, noContent, requestMeta, uuidParam } from '../../lib/params';
import { route, type ResponseSpec, type RouteSpec } from '../../lib/routes';
import type { InvoiceService } from './invoices';
import type { createExpenseService, createPaymentDetailsService, createReminderService } from './records';
import type { createMoneySummaryService } from './summary';

// Money routes (BUILD_SPEC §8 Money): invoices, payments, reminders, expenses, summaries, CSV export and the
// creator's invoicing/payment details. All are the signed-in creator's own; another creator's id is a 404.
// Grovyn keeps records only: nothing here moves money.

export interface MoneyServices {
  invoices: InvoiceService;
  expenses: ReturnType<typeof createExpenseService>;
  reminders: ReturnType<typeof createReminderService>;
  summary: ReturnType<typeof createMoneySummaryService>;
  paymentDetails: ReturnType<typeof createPaymentDetailsService>;
}

const V = err(400, 'Validation failed');
const NF = err(404, 'NOT_FOUND');
const VC = err(409, 'VERSION_CONFLICT (details.currentVersion)');
const IT = err(422, 'INVALID_TRANSITION');
const REUSED = err(409, 'IDEMPOTENCY_KEY_REUSED');
const LOCKED = err(422, 'INVOICE_LOCKED');
const NOT_ISSUED = err(422, 'INVOICE_NOT_ISSUED');
const ok = (schema: z.ZodType, description = 'OK'): ResponseSpec => ({ status: 200, description, schema });
const created = (schema: z.ZodType): ResponseSpec => ({ status: 201, description: 'Created', schema });

const tagged =
  (tag: string) =>
  <B = undefined, Q = undefined>(s: Omit<RouteSpec<B, Q>, 'tags' | 'auth'>): RouteSpec =>
    route<B, Q>({ ...s, tags: [tag], auth: 'creator', responses: [...s.responses, err(401, 'UNAUTHENTICATED')] });
const invoices = tagged('Invoices');
const money = tagged('Money');
const settings = tagged('Settings');

const ME = '/api/v1/me';

export function moneyRoutes(s: () => MoneyServices): RouteSpec[] {
  return [
    // ---- invoices ----
    invoices({
      method: 'get',
      path: `${ME}/invoices`,
      operationId: 'listInvoices',
      summary: 'Your invoices, newest first, with derived status (Paid, Overdue, Part-paid, Due).',
      query: InvoiceListQuery,
      responses: [ok(InvoiceList), V],
      handler: async (c) => {
        c.res.json(await s().invoices.list(creatorUserId(c), c.query));
      },
    }),
    invoices({
      method: 'post',
      path: `${ME}/invoices`,
      operationId: 'createInvoice',
      summary:
        '"New invoice": totals computed by the server; issued (numbered) in the same request unless issueNow is false.',
      body: InvoiceCreateRequest,
      idempotencyKey: 'required',
      responses: [created(InvoiceDetail), V, REUSED],
      handler: async (c) => {
        const r = await s().invoices.create(creatorUserId(c), c.body, c.idempotencyKey as string, requestMeta(c));
        c.res.status(r.status).json(r.body);
      },
    }),
    invoices({
      method: 'get',
      path: `${ME}/invoices/{id}`,
      operationId: 'getInvoice',
      summary: 'One invoice with its lines, payments and balance.',
      responses: [ok(InvoiceDetail), NF],
      handler: async (c) => {
        c.res.json(await s().invoices.get(creatorUserId(c), uuidParam(c)));
      },
    }),
    invoices({
      method: 'patch',
      path: `${ME}/invoices/{id}`,
      operationId: 'updateInvoice',
      summary: 'Edit a draft; on an issued invoice only the due date and notes can change.',
      body: InvoiceUpdateRequest,
      responses: [ok(InvoiceDetail), V, NF, VC, LOCKED, IT],
      handler: async (c) => {
        c.res.json(await s().invoices.patch(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    invoices({
      method: 'delete',
      path: `${ME}/invoices/{id}`,
      operationId: 'deleteInvoice',
      summary: 'Delete a draft. Issued invoices are voided instead, so numbers are never lost.',
      responses: [noContent, NF, LOCKED],
      handler: async (c) => {
        await s().invoices.remove(creatorUserId(c), uuidParam(c));
        c.res.status(204).end();
      },
    }),
    invoices({
      method: 'post',
      path: `${ME}/invoices/{id}/issue`,
      operationId: 'issueInvoice',
      summary: 'Issue a draft: assigns the next number of the financial year and freezes the amounts.',
      body: InvoiceIssueRequest,
      idempotencyKey: 'required',
      responses: [ok(InvoiceDetail), V, NF, VC, IT, REUSED],
      handler: async (c) => {
        const r = await s().invoices.issue(
          creatorUserId(c),
          uuidParam(c),
          c.body.version,
          c.idempotencyKey as string,
          requestMeta(c)
        );
        c.res.status(r.status).json(r.body);
      },
    }),
    invoices({
      method: 'post',
      path: `${ME}/invoices/{id}/void`,
      operationId: 'voidInvoice',
      summary: 'Void an issued invoice with a reason. It keeps its number. Delete its payments first.',
      body: InvoiceVoidRequest,
      responses: [ok(InvoiceDetail), V, NF, VC, IT, err(422, 'INVOICE_HAS_PAYMENTS')],
      handler: async (c) => {
        c.res.json(
          await s().invoices.void(creatorUserId(c), uuidParam(c), c.body.version, c.body.reason, requestMeta(c))
        );
      },
    }),
    invoices({
      method: 'get',
      path: `${ME}/invoices/{id}/print`,
      operationId: 'printInvoice',
      summary: 'Print view (HTML) with your payment details and a UPI QR code. Use the browser to save it as a PDF.',
      responses: [{ status: 200, description: 'text/html' }, NF],
      handler: async (c) => {
        const html = await s().invoices.print(creatorUserId(c), uuidParam(c));
        c.res.setHeader('Content-Type', 'text/html; charset=utf-8');
        c.res.setHeader('Cache-Control', 'no-store');
        c.res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        c.res.setHeader(
          'Content-Security-Policy',
          "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"
        );
        c.res.status(200).end(html);
      },
    }),
    invoices({
      method: 'get',
      path: `${ME}/invoices/{id}/payments`,
      operationId: 'listPayments',
      summary: 'Payments recorded on an invoice.',
      responses: [ok(PaymentList), NF],
      handler: async (c) => {
        c.res.json(await s().invoices.payments.list(creatorUserId(c), uuidParam(c)));
      },
    }),
    invoices({
      method: 'post',
      path: `${ME}/invoices/{id}/payments`,
      operationId: 'recordPayment',
      summary:
        '"Record a payment" (part payments are fine). TDS defaults to what is still expected; status is recomputed.',
      body: PaymentCreateRequest,
      idempotencyKey: 'required',
      responses: [
        created(PaymentCreateResponse),
        V,
        NF,
        IT,
        NOT_ISSUED,
        err(422, 'PAYMENT_EXCEEDS_BALANCE (details.balancePaise)'),
        REUSED,
      ],
      handler: async (c) => {
        const r = await s().invoices.payments.create(
          creatorUserId(c),
          uuidParam(c),
          c.body,
          c.idempotencyKey as string,
          requestMeta(c)
        );
        c.res.status(r.status).json(r.body);
      },
    }),
    invoices({
      method: 'delete',
      path: `${ME}/payments/{id}`,
      operationId: 'deletePayment',
      summary: 'Delete a payment recorded by mistake; the invoice status is recomputed.',
      responses: [noContent, NF],
      handler: async (c) => {
        await s().invoices.payments.remove(creatorUserId(c), uuidParam(c), requestMeta(c));
        c.res.status(204).end();
      },
    }),
    invoices({
      method: 'get',
      path: `${ME}/invoices/{id}/reminder-text`,
      operationId: 'getInvoiceReminderText',
      summary: 'A payment reminder for you to copy and send yourself. Grovyn never messages the client.',
      responses: [ok(ReminderTextResponse), NF, NOT_ISSUED, IT],
      handler: async (c) => {
        c.res.json(await s().invoices.reminderText(creatorUserId(c), uuidParam(c)));
      },
    }),
    invoices({
      method: 'post',
      path: `${ME}/invoices/{id}/reminders`,
      operationId: 'logInvoiceReminder',
      summary: 'Log that you copied the reminder ("Last reminded …").',
      body: InvoiceReminderLogRequest,
      responses: [created(ReminderDto), V, NF, NOT_ISSUED, IT],
      handler: async (c) => {
        c.res.status(201).json(await s().invoices.logReminder(creatorUserId(c), uuidParam(c)));
      },
    }),

    // ---- scheduled reminders (to yourself) ----
    invoices({
      method: 'get',
      path: `${ME}/reminders`,
      operationId: 'listReminders',
      summary: 'Payment reminders you set for yourself (upcoming by default).',
      query: ReminderListQuery,
      responses: [ok(ReminderList), V],
      handler: async (c) => {
        c.res.json(await s().reminders.list(creatorUserId(c), c.query));
      },
    }),
    invoices({
      method: 'post',
      path: `${ME}/reminders`,
      operationId: 'createReminder',
      summary: 'Remind yourself about an invoice at a time: in Today, or by email to you.',
      body: ReminderCreateRequest,
      responses: [created(ReminderDto), V, NOT_ISSUED, IT],
      handler: async (c) => {
        c.res.status(201).json(await s().reminders.create(creatorUserId(c), c.body));
      },
    }),
    invoices({
      method: 'patch',
      path: `${ME}/reminders/{id}`,
      operationId: 'updateReminder',
      summary: 'Change a reminder that has not gone off yet.',
      body: ReminderUpdateRequest,
      responses: [ok(ReminderDto), V, NF, IT],
      handler: async (c) => {
        c.res.json(await s().reminders.patch(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    invoices({
      method: 'delete',
      path: `${ME}/reminders/{id}`,
      operationId: 'deleteReminder',
      summary: 'Delete a reminder.',
      responses: [noContent, NF],
      handler: async (c) => {
        await s().reminders.remove(creatorUserId(c), uuidParam(c));
        c.res.status(204).end();
      },
    }),

    // ---- expenses ----
    money({
      method: 'get',
      path: `${ME}/expenses`,
      operationId: 'listExpenses',
      summary: 'Your expenses, newest first.',
      query: ExpenseListQuery,
      responses: [ok(ExpenseList), V],
      handler: async (c) => {
        c.res.json(await s().expenses.list(creatorUserId(c), c.query));
      },
    }),
    money({
      method: 'post',
      path: `${ME}/expenses`,
      operationId: 'createExpense',
      summary: '"Add expense".',
      body: ExpenseCreateRequest,
      responses: [created(ExpenseDto), V],
      handler: async (c) => {
        c.res.status(201).json(await s().expenses.create(creatorUserId(c), c.body));
      },
    }),
    money({
      method: 'patch',
      path: `${ME}/expenses/{id}`,
      operationId: 'updateExpense',
      summary: 'Edit an expense.',
      body: ExpenseUpdateRequest,
      responses: [ok(ExpenseDto), V, NF],
      handler: async (c) => {
        c.res.json(await s().expenses.patch(creatorUserId(c), uuidParam(c), c.body));
      },
    }),
    money({
      method: 'delete',
      path: `${ME}/expenses/{id}`,
      operationId: 'deleteExpense',
      summary: 'Delete an expense.',
      responses: [noContent, NF],
      handler: async (c) => {
        await s().expenses.remove(creatorUserId(c), uuidParam(c));
        c.res.status(204).end();
      },
    }),

    // ---- summaries ----
    money({
      method: 'get',
      path: `${ME}/money/summary`,
      operationId: 'getMoneySummary',
      summary:
        'Money KPIs as of today, and totals for a period (default: this financial year) by month, client or status.',
      query: MoneySummaryQuery,
      responses: [ok(MoneySummary), V],
      handler: async (c) => {
        c.res.json(await s().summary.summary(creatorUserId(c), c.query));
      },
    }),
    money({
      method: 'get',
      path: `${ME}/money/barter`,
      operationId: 'getBarterSummary',
      summary: 'Barter and products received across your collaborations.',
      responses: [ok(BarterSummary)],
      handler: async (c) => {
        c.res.json(await s().summary.barter(creatorUserId(c)));
      },
    }),
    money({
      method: 'get',
      path: `${ME}/money/export.csv`,
      operationId: 'exportMoneyCsv',
      summary: 'CSV of invoices, payments, expenses and barter (all time unless from/to are given).',
      query: MoneyExportQuery,
      responses: [{ status: 200, description: 'text/csv' }, V],
      handler: async (c) => {
        const r = await s().summary.exportCsv(creatorUserId(c), c.query, requestMeta(c));
        c.res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        c.res.setHeader('Content-Disposition', `attachment; filename="${r.filename}"`);
        c.res.setHeader('Cache-Control', 'no-store');
        c.res.status(200).end(r.csv);
      },
    }),

    // ---- invoicing and payment details ----
    settings({
      method: 'get',
      path: `${ME}/payment-details`,
      operationId: 'getPaymentDetails',
      summary: 'Your invoicing settings and payment details (account number masked).',
      responses: [ok(PaymentDetailsDto)],
      handler: async (c) => {
        c.res.json(await s().paymentDetails.get(creatorUserId(c)));
      },
    }),
    settings({
      method: 'put',
      path: `${ME}/payment-details`,
      operationId: 'putPaymentDetails',
      summary:
        'Save your invoicing settings and payment details. PAN, GSTIN and the account number are stored encrypted.',
      body: PaymentDetailsPutRequest,
      responses: [ok(PaymentDetailsDto), V],
      handler: async (c) => {
        c.res.json(await s().paymentDetails.put(creatorUserId(c), c.body, requestMeta(c)));
      },
    }),
  ];
}
