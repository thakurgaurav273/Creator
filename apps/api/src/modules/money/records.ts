import {
  formatIsoDate,
  formatPaise,
  maskAccount,
  type ExpenseCreateRequest,
  type ExpenseListQuery,
  type ExpenseUpdateRequest,
  type PaymentDetailsPutRequest,
  type ReminderChannel,
  type ReminderCreateRequest,
  type ReminderListQuery,
  type ReminderUpdateRequest,
} from '@grovyn/contracts';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ServiceDeps } from '../../deps';
import { audit } from '../../lib/audit';
import { decrypt, encrypt } from '../../lib/crypto';
import { dateIn } from '../../lib/dates';
import { AppError, fieldError } from '../../lib/errors';
import { decodeCursor, page } from '../../lib/pagination';
import { queueEmail } from '../email/queue';
import { assertStateCode, creatorCtx, iso, type Q, type Trx } from '../workspace/common';
import { syncTasks } from '../workspace/tasks';
import { rowBalance } from './invoice-core';

// Expenses, scheduled payment reminders and the creator's invoicing/payment details (BUILD_SPEC §3G, §8 Money,
// Settings › Invoicing and payments). Private to the creator; nothing here reaches a public endpoint.

type In<T extends z.ZodType> = z.infer<T>;
type Meta = { ipHash: Buffer | null; requestId: string | null };

// ---------------------------------------------------------------------------------------------------------------
// Expenses

const expenseQuery = (q: Q, creatorId: string) =>
  q
    .selectFrom('expenses as e')
    .leftJoin('collaborations as c', 'c.id', 'e.collaboration_id')
    .selectAll('e')
    .select(['c.title as collab_title'])
    .where('e.creator_id', '=', creatorId);
type ExpenseRow = Awaited<ReturnType<ReturnType<typeof expenseQuery>['executeTakeFirstOrThrow']>>;
const expenseDto = (e: ExpenseRow) => ({
  id: e.id,
  spentOn: e.spent_on,
  description: e.description,
  amountPaise: Number(e.amount_paise),
  collaboration: e.collaboration_id && e.collab_title ? { id: e.collaboration_id, title: e.collab_title } : null,
  createdAt: e.created_at.toISOString(),
  updatedAt: e.updated_at.toISOString(),
});

async function ownCollab(q: Q, creatorId: string, id: string | null | undefined): Promise<void> {
  if (!id) return;
  const c = await q
    .selectFrom('collaborations')
    .select('id')
    .where('id', '=', id)
    .where('creator_id', '=', creatorId)
    .executeTakeFirst();
  if (!c) throw fieldError('collaborationId', 'Choose one of your collaborations.');
}

export function createExpenseService(d: ServiceDeps) {
  const { db } = d;
  const tx = <T>(fn: (trx: Trx) => Promise<T>) => db.transaction().execute(fn);
  const get = async (q: Q, creatorId: string, id: string) => {
    const e = await expenseQuery(q, creatorId).where('e.id', '=', id).executeTakeFirst();
    if (!e) throw new AppError('NOT_FOUND');
    return expenseDto(e);
  };
  return {
    async list(userId: string, q: In<typeof ExpenseListQuery>) {
      const c = await creatorCtx(db, userId);
      let query = expenseQuery(db, c.id).select(sql<string>`e.spent_on::text`.as('on_text'));
      if (q.from) query = query.where('e.spent_on', '>=', q.from);
      if (q.to) query = query.where('e.spent_on', '<=', q.to);
      if (q.collaborationId) query = query.where('e.collaboration_id', '=', q.collaborationId);
      if (q.cursor) {
        const [on, id] = decodeCursor(q.cursor, ['date', 'uuid']) as [string, string];
        query = query.where(sql<boolean>`(e.spent_on, e.id) < (${on}::date, ${id}::uuid)`);
      }
      const rows = await query
        .orderBy('e.spent_on', 'desc')
        .orderBy('e.id', 'desc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.on_text, r.id]);
      return { items: p.items.map(expenseDto), nextCursor: p.nextCursor };
    },
    async create(userId: string, b: In<typeof ExpenseCreateRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        await ownCollab(trx, c.id, b.collaborationId);
        const spentOn = b.spentOn ?? c.today;
        if (spentOn > c.today) throw fieldError('spentOn', 'The date cannot be in the future.');
        const r = await trx
          .insertInto('expenses')
          .values({
            creator_id: c.id,
            description: b.description,
            amount_paise: b.amountPaise,
            spent_on: spentOn,
            collaboration_id: b.collaborationId ?? null,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        return get(trx, c.id, r.id);
      });
    },
    async patch(userId: string, id: string, b: In<typeof ExpenseUpdateRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        await get(trx, c.id, id);
        await ownCollab(trx, c.id, b.collaborationId);
        if (b.spentOn && b.spentOn > c.today) throw fieldError('spentOn', 'The date cannot be in the future.');
        const set: Record<string, unknown> = {};
        if (b.description !== undefined) set.description = b.description;
        if (b.amountPaise !== undefined) set.amount_paise = b.amountPaise;
        if (b.spentOn !== undefined) set.spent_on = b.spentOn;
        if (b.collaborationId !== undefined) set.collaboration_id = b.collaborationId;
        if (Object.keys(set).length) await trx.updateTable('expenses').set(set).where('id', '=', id).execute();
        return get(trx, c.id, id);
      });
    },
    async remove(userId: string, id: string) {
      await tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        await get(trx, c.id, id);
        await trx.deleteFrom('expenses').where('id', '=', id).execute();
      });
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Scheduled reminders (to the creator themself: in Today, or by email). COPIED rows are logged by the invoice
// service when the creator copies the reminder text.

const reminderQuery = (q: Q, creatorId: string) =>
  q
    .selectFrom('reminders as r')
    .innerJoin('invoices as i', 'i.id', 'r.target_id')
    .selectAll('r')
    .select(['i.number as invoice_number', sql<string>`r.remind_at::text`.as('at_text')])
    .where('r.creator_id', '=', creatorId);
type ReminderRow = Awaited<ReturnType<ReturnType<typeof reminderQuery>['executeTakeFirstOrThrow']>>;
export const reminderDto = (r: ReminderRow) => ({
  id: r.id,
  invoiceId: r.target_id,
  invoiceNumber: r.invoice_number,
  channel: r.channel as ReminderChannel,
  remindAt: r.remind_at.toISOString(),
  sentAt: iso(r.sent_at),
  note: r.note,
  createdAt: r.created_at.toISOString(),
});

export const REMINDERS_SEND_JOB = 'reminders.send';

export function createReminderService(d: ServiceDeps) {
  const { db } = d;
  const tx = <T>(fn: (trx: Trx) => Promise<T>) => db.transaction().execute(fn);
  const get = async (q: Q, creatorId: string, id: string) => {
    const r = await reminderQuery(q, creatorId).where('r.id', '=', id).executeTakeFirst();
    if (!r) throw new AppError('NOT_FOUND');
    return r;
  };
  /** Only a scheduled reminder that has not gone off can change. */
  const editable = (r: ReminderRow) => {
    if (r.channel === 'COPIED' || r.sent_at) throw new AppError('INVALID_TRANSITION');
  };
  const future = (at: string, now: Date) => {
    if (new Date(at).getTime() <= now.getTime()) throw fieldError('remindAt', 'Pick a time in the future.');
  };
  return {
    async list(userId: string, q: In<typeof ReminderListQuery>) {
      const c = await creatorCtx(db, userId);
      let query = reminderQuery(db, c.id);
      if (q.invoiceId) query = query.where('r.target_id', '=', q.invoiceId);
      if (q.filter === 'upcoming') query = query.where('r.channel', '<>', 'COPIED').where('r.sent_at', 'is', null);
      if (q.cursor) {
        const [at, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']) as [string, string];
        query = query.where(sql<boolean>`(r.remind_at, r.id) > (${at}::timestamptz, ${id}::uuid)`);
      }
      const rows = await query
        .orderBy('r.remind_at', 'asc')
        .orderBy('r.id', 'asc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.at_text, r.id]);
      return { items: p.items.map(reminderDto), nextCursor: p.nextCursor };
    },
    async create(userId: string, b: In<typeof ReminderCreateRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const inv = await trx
          .selectFrom('invoices')
          .select(['status'])
          .where('id', '=', b.invoiceId)
          .where('creator_id', '=', c.id)
          .executeTakeFirst();
        if (!inv) throw fieldError('invoiceId', 'Choose one of your invoices.');
        if (inv.status === 'DRAFT') throw new AppError('INVOICE_NOT_ISSUED');
        if (inv.status === 'VOID' || inv.status === 'PAID') throw new AppError('INVALID_TRANSITION');
        future(b.remindAt, new Date());
        const r = await trx
          .insertInto('reminders')
          .values({
            creator_id: c.id,
            target_id: b.invoiceId,
            channel: b.channel,
            remind_at: new Date(b.remindAt),
            note: b.note ?? null,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await syncTasks(trx, c.id);
        return reminderDto(await get(trx, c.id, r.id));
      });
    },
    async patch(userId: string, id: string, b: In<typeof ReminderUpdateRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        editable(await get(trx, c.id, id));
        if (b.remindAt) future(b.remindAt, new Date());
        const set: Record<string, unknown> = {};
        if (b.channel !== undefined) set.channel = b.channel;
        if (b.remindAt !== undefined) set.remind_at = new Date(b.remindAt);
        if (b.note !== undefined) set.note = b.note;
        if (Object.keys(set).length) await trx.updateTable('reminders').set(set).where('id', '=', id).execute();
        await syncTasks(trx, c.id);
        return reminderDto(await get(trx, c.id, id));
      });
    },
    async remove(userId: string, id: string) {
      await tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        await get(trx, c.id, id);
        await trx.deleteFrom('reminders').where('id', '=', id).execute();
        await syncTasks(trx, c.id);
      });
    },

    /**
     * Worker (`reminders.send`, every 5 minutes): reminders whose time has come are marked sent; email ones queue an
     * email to the creator in the same transaction (outbox). Reminders for invoices that are paid or void are
     * marked sent without an email. Rows are claimed with SKIP LOCKED, so two workers never send one twice.
     */
    async sendDue(now: Date = new Date()): Promise<number> {
      return tx(async (trx) => {
        const due = await trx
          .selectFrom('reminders as r')
          .innerJoin('invoices as i', 'i.id', 'r.target_id')
          .innerJoin('creators as c', 'c.id', 'r.creator_id')
          .innerJoin('users as u', 'u.id', 'c.user_id')
          .select([
            'r.id',
            'r.channel',
            'r.note',
            'i.status',
            'i.number',
            'i.client_name',
            'i.due_date',
            'i.total_paise',
            'c.display_name',
            'u.email',
            'u.timezone',
            sql<string>`(SELECT coalesce(sum(p.amount_paise), 0)::text FROM payments p WHERE p.invoice_id = i.id)`.as(
              'received'
            ),
            sql<string>`(SELECT coalesce(sum(p.tds_deducted_paise), 0)::text FROM payments p WHERE p.invoice_id = i.id)`.as(
              'tds_paid'
            ),
          ])
          .where('r.sent_at', 'is', null)
          .where('r.channel', '<>', 'COPIED')
          .where('r.remind_at', '<=', now)
          .orderBy('r.remind_at')
          .limit(100)
          .forUpdate('r')
          .skipLocked()
          .execute();
        for (const r of due) {
          const balance = rowBalance(r);
          const open = (r.status === 'ISSUED' || r.status === 'PARTIALLY_PAID') && balance > 0;
          if (open && r.channel === 'EMAIL_TO_CREATOR')
            await queueEmail(trx, d.email, {
              template: 'invoice_reminder',
              to: r.email,
              vars: {
                displayName: r.display_name,
                number: r.number ?? '',
                client: r.client_name,
                balance: formatPaise(balance),
                dueOn: formatIsoDate(r.due_date),
                overdue: r.due_date < dateIn(r.timezone, now),
                note: r.note,
                moneyUrl: new URL('/app/money', d.appOrigin).toString(),
              },
              related: { type: 'reminder', id: r.id },
            });
          await trx.updateTable('reminders').set({ sent_at: now }).where('id', '=', r.id).execute();
        }
        return due.length;
      });
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Invoicing and payment details (Settings › Invoicing and payments; Q8: PAN, GSTIN and the account are encrypted)

export function createPaymentDetailsService(d: ServiceDeps) {
  const { db } = d;
  const read = async (q: Q, creatorId: string) => {
    const c = await q
      .selectFrom('creators')
      .select([
        'invoice_prefix',
        'pay_within_days',
        'gst_registered',
        'business_name',
        'billing_address',
        'gst_state_code',
        'pan_encrypted',
        'gstin_encrypted',
      ])
      .where('id', '=', creatorId)
      .executeTakeFirstOrThrow();
    const p = await q
      .selectFrom('creator_payment_details')
      .selectAll()
      .where('creator_id', '=', creatorId)
      .executeTakeFirst();
    return {
      invoicePrefix: c.invoice_prefix,
      payWithinDays: c.pay_within_days,
      gstRegistered: c.gst_registered,
      businessName: c.business_name,
      billingAddress: c.billing_address,
      gstStateCode: c.gst_state_code,
      pan: c.pan_encrypted ? decrypt(d.ring, c.pan_encrypted) : null,
      gstin: c.gstin_encrypted ? decrypt(d.ring, c.gstin_encrypted) : null,
      upiId: p?.upi_id ?? null,
      accountHolder: p?.account_holder ?? null,
      bankName: p?.bank_name ?? null,
      accountNumberMasked: p?.account_last4 ? maskAccount(p.account_last4) : null,
      ifsc: p?.ifsc ?? null,
      hasPaymentMethod: !!(p?.upi_id || p?.account_last4),
      helperText:
        'These appear on your invoices. They are never shown on your public profile. Check GST and TDS with your CA.',
    };
  };
  return {
    async get(userId: string) {
      const c = await creatorCtx(db, userId);
      return read(db, c.id);
    },
    /** Replaces the whole form (PUT). The account number is kept when omitted and removed when null. */
    async put(userId: string, b: In<typeof PaymentDetailsPutRequest>, meta: Meta) {
      return db.transaction().execute(async (trx) => {
        const c = await creatorCtx(trx, userId);
        await assertStateCode(trx, 'gstStateCode', b.gstStateCode);
        const cur = await trx
          .selectFrom('creator_payment_details')
          .select(['account_number_encrypted', 'account_last4'])
          .where('creator_id', '=', c.id)
          .forUpdate()
          .executeTakeFirst();
        const account =
          b.accountNumber === undefined
            ? { enc: cur?.account_number_encrypted ?? null, last4: cur?.account_last4 ?? null }
            : b.accountNumber === null
              ? { enc: null, last4: null }
              : { enc: encrypt(d.ring, b.accountNumber), last4: b.accountNumber.slice(-4) };
        if (account.enc && !b.ifsc) throw fieldError('ifsc', 'Add a valid 11-character IFSC for bank transfers.');
        await trx
          .updateTable('creators')
          .set({
            invoice_prefix: b.invoicePrefix,
            pay_within_days: b.payWithinDays,
            gst_registered: b.gstRegistered,
            business_name: b.businessName ?? null,
            billing_address: b.billingAddress ?? null,
            gst_state_code: b.gstStateCode ?? null,
            pan_encrypted: b.pan ? encrypt(d.ring, b.pan) : null,
            gstin_encrypted: b.gstin ? encrypt(d.ring, b.gstin) : null,
          })
          .where('id', '=', c.id)
          .execute();
        const row = {
          upi_id: b.upiId ?? null,
          account_holder: b.accountHolder ?? null,
          bank_name: b.bankName ?? null,
          account_number_encrypted: account.enc,
          account_last4: account.last4,
          ifsc: b.ifsc ?? null,
        };
        await trx
          .insertInto('creator_payment_details')
          .values({ creator_id: c.id, ...row })
          .onConflict((oc) =>
            oc.column('creator_id').doUpdateSet({ ...row, version: sql`creator_payment_details.version + 1` })
          )
          .execute();
        await audit(trx, {
          actorType: 'CREATOR',
          actorUserId: userId,
          category: 'SETTINGS',
          action: 'payment_details.update',
          subjectType: 'creator',
          subjectId: c.id,
          // Which kinds of detail are set, never their values.
          details: {
            upi: !!row.upi_id,
            bankAccount: !!account.enc,
            pan: !!b.pan,
            gstin: !!b.gstin,
            gstRegistered: b.gstRegistered,
          },
          ...meta,
        });
        return read(trx, c.id);
      });
    },
  };
}
