import {
  addCalendarDays,
  balanceAfterPayments,
  defaultPaymentTds,
  expectedTds,
  MONEY_HELP,
  reminderText,
  upiLink,
  type GstType,
  type InvoiceCreateRequest,
  type InvoiceListQuery,
  type InvoiceUpdateRequest,
  type PaymentCreateRequest,
} from '@grovyn/contracts';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ServiceDeps } from '../../deps';
import { audit } from '../../lib/audit';
import { AppError, fieldError } from '../../lib/errors';
import { withIdempotency } from '../../lib/idempotency';
import { decodeCursor, page } from '../../lib/pagination';
import { assertStateCode, checkVersion, creatorCtx, type Trx } from '../workspace/common';
import { syncTasks } from '../workspace/tasks';
import {
  billingOf,
  insertDraft,
  invoiceDto,
  invoiceQuery,
  issueLocked,
  loadInvoice,
  loadPayments,
  paymentDto,
  recomputeStatus,
  resolveClient,
  resolveCollab,
  totalsFor,
  writeLines,
  type Client,
} from './invoice-core';
import { renderInvoiceHtml } from './print';

// Invoices and payments (BUILD_SPEC §7 Invoices, §8 Money; Q5, Q6, Q25, Q26; ADR-015). Every write runs in one
// transaction that also keeps the money tasks on Today in step.

type In<T extends z.ZodType> = z.infer<T>;
type Meta = { ipHash: Buffer | null; requestId: string | null };

export function createInvoiceService(d: ServiceDeps) {
  const { db } = d;
  const tx = <T>(fn: (trx: Trx) => Promise<T>) => db.transaction().execute(fn);

  /** Locks the invoice row; every write to an invoice or its payments goes through here first. */
  const lock = async (trx: Trx, creatorId: string, id: string) => {
    const r = await trx
      .selectFrom('invoices')
      .selectAll()
      .where('id', '=', id)
      .where('creator_id', '=', creatorId)
      .forUpdate()
      .executeTakeFirst();
    if (!r) throw new AppError('NOT_FOUND');
    return r;
  };

  const moneyAudit = (
    trx: Trx,
    userId: string,
    action: string,
    invoiceId: string,
    details: Record<string, unknown>,
    meta: Meta
  ) =>
    audit(trx, {
      actorType: 'CREATOR',
      actorUserId: userId,
      category: 'MONEY',
      action,
      subjectType: 'invoice',
      subjectId: invoiceId,
      details,
      ...meta,
    });

  return {
    async list(userId: string, q: In<typeof InvoiceListQuery>) {
      const c = await creatorCtx(db, userId);
      let query = invoiceQuery(db, c.id);
      if (q.filter === 'open') query = query.where('i.status', 'in', ['ISSUED', 'PARTIALLY_PAID']);
      if (q.filter === 'overdue')
        query = query.where('i.status', 'in', ['ISSUED', 'PARTIALLY_PAID']).where('i.due_date', '<', c.today);
      if (q.filter === 'paid') query = query.where('i.status', '=', 'PAID');
      if (q.filter === 'draft') query = query.where('i.status', '=', 'DRAFT');
      if (q.filter === 'void') query = query.where('i.status', '=', 'VOID');
      if (q.collaborationId) query = query.where('i.collaboration_id', '=', q.collaborationId);
      if (q.brandId) query = query.where('i.brand_id', '=', q.brandId);
      if (q.cursor) {
        const [at, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']) as [string, string];
        query = query.where(sql<boolean>`(i.created_at, i.id) < (${at}::timestamptz, ${id}::uuid)`);
      }
      const rows = await query
        .orderBy('i.created_at', 'desc')
        .orderBy('i.id', 'desc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.at_text, r.id]);
      return { items: p.items.map((r) => invoiceDto(r, c.today)), nextCursor: p.nextCursor };
    },

    async get(userId: string, id: string) {
      const c = await creatorCtx(db, userId);
      return loadInvoice(db, c.id, id, c.today);
    },

    /** "New invoice": created and, by default, issued in the same transaction (Q25). */
    async create(userId: string, b: In<typeof InvoiceCreateRequest>, idempotencyKey: string, meta: Meta) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        return withIdempotency(trx, `invoice.create:${c.id}`, idempotencyKey, b, async () => {
          const bill = await billingOf(trx, c.id);
          const client = await resolveClient(trx, c.id, b);
          if (b.clientAddress !== undefined) client.address = b.clientAddress;
          if (b.clientGstin !== undefined) client.gstin = b.clientGstin;
          if (b.clientStateCode !== undefined) client.stateCode = b.clientStateCode;
          const collab = await resolveCollab(trx, c.id, b.collaborationId, client.brandId);
          const id = await insertDraft(trx, {
            creatorId: c.id,
            client,
            collaborationId: collab?.id ?? null,
            kind: b.kind,
            lines: b.lines,
            gstRateBp: b.gstRateBp ?? (bill.gst_registered ? 1800 : 0),
            gstType: b.gstType,
            tdsRateBp: b.tdsRateBp,
            tdsSection: b.tdsSection ?? null,
            dueDate: b.dueDate ?? addCalendarDays(c.today, collab?.pay_within_days ?? bill.pay_within_days),
            notes: b.notes ?? null,
            creatorStateCode: bill.gst_state_code,
          });
          if (b.issueNow) {
            await issueLocked(trx, c.id, id);
            const inv = await trx
              .selectFrom('invoices')
              .select('number')
              .where('id', '=', id)
              .executeTakeFirstOrThrow();
            await moneyAudit(trx, userId, 'invoice.issue', id, { number: inv.number }, meta);
          }
          await syncTasks(trx, c.id);
          return { status: 201, body: await loadInvoice(trx, c.id, id, c.today) };
        });
      });
    },

    /** A draft can change anything; an issued invoice only its due date and notes (§7: issue freezes amounts). */
    async patch(userId: string, id: string, b: In<typeof InvoiceUpdateRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const cur = await lock(trx, c.id, id);
        checkVersion(cur.version, b.version);
        if (cur.status === 'VOID') throw new AppError('INVALID_TRANSITION');
        const clientChanged = b.brandId !== undefined || b.clientName !== undefined;
        const taxChanged =
          b.gstRateBp !== undefined || b.gstType !== undefined || b.clientStateCode !== undefined || clientChanged;
        const frozen =
          clientChanged ||
          taxChanged ||
          [b.collaborationId, b.kind, b.lines, b.tdsRateBp, b.tdsSection, b.clientAddress, b.clientGstin].some(
            (v) => v !== undefined
          );
        if (cur.status !== 'DRAFT' && frozen) throw new AppError('INVOICE_LOCKED');

        const set: Record<string, unknown> = {};
        if (b.dueDate !== undefined) set.due_date = b.dueDate;
        if (b.notes !== undefined) set.notes = b.notes;
        if (frozen) {
          const bill = await billingOf(trx, c.id);
          const client: Client = clientChanged
            ? await resolveClient(trx, c.id, {
                brandId: b.brandId !== undefined ? b.brandId : cur.brand_id,
                clientName: b.clientName !== undefined ? b.clientName : cur.client_name,
              })
            : {
                brandId: cur.brand_id,
                name: cur.client_name,
                address: cur.client_address,
                gstin: cur.client_gstin,
                stateCode: cur.client_state_code,
              };
          if (b.clientAddress !== undefined) client.address = b.clientAddress;
          if (b.clientGstin !== undefined) client.gstin = b.clientGstin;
          if (b.clientStateCode !== undefined) client.stateCode = b.clientStateCode;
          await assertStateCode(trx, 'clientStateCode', client.stateCode);
          const collab = await resolveCollab(
            trx,
            c.id,
            b.collaborationId !== undefined ? b.collaborationId : cur.collaboration_id,
            client.brandId
          );
          const lines =
            b.lines ??
            (
              await trx
                .selectFrom('invoice_line_items')
                .selectAll()
                .where('invoice_id', '=', id)
                .orderBy('position')
                .execute()
            ).map((l) => ({
              description: l.description,
              quantity: l.quantity,
              unitPricePaise: Number(l.unit_price_paise),
            }));
          // The split is re-derived when the rate or the client changes, unless the creator chose one.
          const gstType: GstType | undefined = b.gstType ?? (taxChanged ? undefined : (cur.gst_type as GstType));
          const t = totalsFor({
            lines,
            gstRateBp: b.gstRateBp ?? cur.gst_rate_bp,
            gstType,
            creatorStateCode: bill.gst_state_code,
            clientStateCode: client.stateCode,
          });
          Object.assign(set, {
            brand_id: client.brandId,
            client_name: client.name,
            client_address: client.address,
            client_gstin: client.gstin,
            client_state_code: client.stateCode,
            collaboration_id: collab?.id ?? null,
            kind: b.kind ?? cur.kind,
            subtotal_paise: t.subtotalPaise,
            gst_rate_bp: t.gstRateBp,
            gst_type: t.gstType,
            cgst_paise: t.cgstPaise,
            sgst_paise: t.sgstPaise,
            igst_paise: t.igstPaise,
            total_paise: t.totalPaise,
            tds_rate_bp: b.tdsRateBp ?? cur.tds_rate_bp,
            tds_section: b.tdsSection !== undefined ? b.tdsSection : cur.tds_section,
          });
          if (b.lines) await writeLines(trx, id, b.lines);
        }
        await trx
          .updateTable('invoices')
          .set({ ...set, version: sql`version + 1` })
          .where('id', '=', id)
          .execute();
        await syncTasks(trx, c.id);
        return loadInvoice(trx, c.id, id, c.today);
      });
    },

    /** Only a draft can be deleted: an issued number is never reused or lost (§7, VOID keeps it). */
    async remove(userId: string, id: string) {
      await tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const cur = await lock(trx, c.id, id);
        if (cur.status !== 'DRAFT') throw new AppError('INVOICE_LOCKED');
        await trx.deleteFrom('invoices').where('id', '=', id).execute();
        await syncTasks(trx, c.id);
      });
    },

    async issue(userId: string, id: string, version: number, idempotencyKey: string, meta: Meta) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        return withIdempotency(trx, `invoice.issue:${c.id}`, idempotencyKey, { id, version }, async () => {
          const cur = await lock(trx, c.id, id);
          checkVersion(cur.version, version);
          await issueLocked(trx, c.id, id);
          const inv = await trx.selectFrom('invoices').select('number').where('id', '=', id).executeTakeFirstOrThrow();
          await moneyAudit(trx, userId, 'invoice.issue', id, { number: inv.number }, meta);
          await syncTasks(trx, c.id);
          return { status: 200, body: await loadInvoice(trx, c.id, id, c.today) };
        });
      });
    },

    /** VOID keeps the number and needs a reason. Payments must be deleted first, so totals never hide money. */
    async void(userId: string, id: string, version: number, reason: string, meta: Meta) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const cur = await lock(trx, c.id, id);
        checkVersion(cur.version, version);
        if (cur.status === 'DRAFT' || cur.status === 'VOID') throw new AppError('INVALID_TRANSITION');
        if ((await loadPayments(trx, id)).length) throw new AppError('INVOICE_HAS_PAYMENTS');
        await trx
          .updateTable('invoices')
          .set({ status: 'VOID', voided_at: new Date(), void_reason: reason, version: sql`version + 1` })
          .where('id', '=', id)
          .execute();
        await moneyAudit(trx, userId, 'invoice.void', id, { number: cur.number }, meta);
        await syncTasks(trx, c.id);
        return loadInvoice(trx, c.id, id, c.today);
      });
    },

    payments: {
      async list(userId: string, invoiceId: string) {
        const c = await creatorCtx(db, userId);
        await loadInvoice(db, c.id, invoiceId, c.today);
        return { items: (await loadPayments(db, invoiceId)).map(paymentDto) };
      },

      /**
       * "Record a payment" (Q26). The invoice row is locked, so two payments at once cannot both fit a balance that
       * only holds one. TDS defaults to what is still expected. Status is recomputed in the same transaction.
       */
      async create(
        userId: string,
        invoiceId: string,
        b: In<typeof PaymentCreateRequest>,
        idempotencyKey: string,
        meta: Meta
      ) {
        return tx(async (trx) => {
          const c = await creatorCtx(trx, userId);
          return withIdempotency(trx, `payment.create:${c.id}`, idempotencyKey, { invoiceId, ...b }, async () => {
            const inv = await lock(trx, c.id, invoiceId);
            if (inv.status === 'DRAFT') throw new AppError('INVOICE_NOT_ISSUED');
            if (inv.status === 'VOID') throw new AppError('INVALID_TRANSITION');
            const receivedOn = b.receivedOn ?? c.today;
            if (receivedOn > c.today) throw fieldError('receivedOn', 'The payment date cannot be in the future.');
            const pays = (await loadPayments(trx, invoiceId)).map((p) => ({
              amountPaise: Number(p.amount_paise),
              tdsDeductedPaise: Number(p.tds_deducted_paise),
            }));
            const balance = balanceAfterPayments(Number(inv.total_paise), pays);
            const tdsSoFar = pays.reduce((s, p) => s + p.tdsDeductedPaise, 0);
            const tds =
              b.tdsDeductedPaise ??
              defaultPaymentTds(
                expectedTds(Number(inv.subtotal_paise), inv.tds_rate_bp),
                tdsSoFar,
                balance,
                b.amountPaise
              );
            if (b.amountPaise + tds > balance)
              throw new AppError('PAYMENT_EXCEEDS_BALANCE', { details: { balancePaise: Math.max(0, balance) } });
            const p = await trx
              .insertInto('payments')
              .values({
                creator_id: c.id,
                invoice_id: invoiceId,
                amount_paise: b.amountPaise,
                tds_deducted_paise: tds,
                received_on: receivedOn,
                method: b.method,
                reference: b.reference ?? null,
                notes: b.notes ?? null,
              })
              .returningAll()
              .executeTakeFirstOrThrow();
            await recomputeStatus(trx, invoiceId);
            await moneyAudit(trx, userId, 'payment.create', invoiceId, { paymentId: p.id }, meta);
            await syncTasks(trx, c.id);
            return {
              status: 201,
              body: { payment: paymentDto(p), invoice: await loadInvoice(trx, c.id, invoiceId, c.today) },
            };
          });
        });
      },

      async remove(userId: string, paymentId: string, meta: Meta) {
        await tx(async (trx) => {
          const c = await creatorCtx(trx, userId);
          const p = await trx
            .selectFrom('payments')
            .select(['id', 'invoice_id'])
            .where('id', '=', paymentId)
            .where('creator_id', '=', c.id)
            .executeTakeFirst();
          if (!p) throw new AppError('NOT_FOUND');
          await lock(trx, c.id, p.invoice_id);
          await trx.deleteFrom('payments').where('id', '=', paymentId).execute();
          await recomputeStatus(trx, p.invoice_id);
          await moneyAudit(trx, userId, 'payment.delete', p.invoice_id, { paymentId }, meta);
          await syncTasks(trx, c.id);
        });
      },
    },

    /** The reminder text the creator copies and sends themself (WS reminder). Grovyn never messages the brand. */
    async reminderText(userId: string, id: string) {
      const c = await creatorCtx(db, userId);
      const inv = await loadInvoice(db, c.id, id, c.today);
      if (inv.status === 'DRAFT') throw new AppError('INVOICE_NOT_ISSUED');
      if (inv.status === 'VOID' || inv.balancePaise <= 0) throw new AppError('INVALID_TRANSITION');
      const pay = await db
        .selectFrom('creator_payment_details')
        .select(['upi_id', 'account_holder'])
        .where('creator_id', '=', c.id)
        .executeTakeFirst();
      const overdue = inv.displayStatus === 'OVERDUE';
      const number = inv.number as string;
      return {
        text: reminderText({
          client: inv.client.name,
          number,
          balancePaise: inv.balancePaise,
          dueDate: inv.dueDate,
          overdue,
          upiId: pay?.upi_id ?? null,
        }),
        overdue,
        lastRemindedAt: inv.lastRemindedAt,
        upiLink: pay?.upi_id
          ? upiLink({
              upiId: pay.upi_id,
              payeeName: pay.account_holder || c.displayName,
              amountPaise: inv.balancePaise,
              number,
            })
          : null,
        note: 'Grovyn does not send messages yet. Copy it, send it yourself, and the reminder is logged.',
      };
    },

    /** "Copy" logs the reminder (WS "logged on copy"). */
    async logReminder(userId: string, id: string) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const inv = await lock(trx, c.id, id);
        if (inv.status === 'DRAFT') throw new AppError('INVOICE_NOT_ISSUED');
        if (inv.status === 'VOID') throw new AppError('INVALID_TRANSITION');
        const now = new Date();
        const r = await trx
          .insertInto('reminders')
          .values({ creator_id: c.id, target_id: id, channel: 'COPIED', remind_at: now, sent_at: now })
          .returningAll()
          .executeTakeFirstOrThrow();
        return {
          id: r.id,
          invoiceId: id,
          invoiceNumber: inv.number,
          channel: 'COPIED' as const,
          remindAt: r.remind_at.toISOString(),
          sentAt: now.toISOString(),
          note: r.note,
          createdAt: r.created_at.toISOString(),
        };
      });
    },

    /** Print view (WS invView): the creator's own invoice as HTML, with the UPI QR. Private, never cached. */
    async print(userId: string, id: string) {
      const c = await creatorCtx(db, userId);
      const inv = await loadInvoice(db, c.id, id, c.today);
      const me = await db
        .selectFrom('creators')
        .select([
          'display_name',
          'full_name',
          'business_name',
          'billing_address',
          'city',
          'pan_encrypted',
          'gstin_encrypted',
        ])
        .where('id', '=', c.id)
        .executeTakeFirstOrThrow();
      const pay = await db
        .selectFrom('creator_payment_details')
        .selectAll()
        .where('creator_id', '=', c.id)
        .executeTakeFirst();
      return renderInvoiceHtml({ invoice: inv, creator: me, payment: pay ?? null, ring: d.ring, help: MONEY_HELP });
    },
  };
}

export type InvoiceService = ReturnType<typeof createInvoiceService>;
