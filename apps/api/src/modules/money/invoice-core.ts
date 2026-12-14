import {
  balanceAfterPayments,
  defaultGstType,
  displayStatus,
  expectedTds,
  indianFy,
  invoiceNumber,
  invoiceTotals,
  MONEY_HELP,
  type GstType,
  type InvoiceKind,
  type InvoiceStatus,
  type PaymentMethod,
} from '@grovyn/contracts';
import { sql } from 'kysely';
import { dateIn } from '../../lib/dates';
import { AppError, fieldError } from '../../lib/errors';
import { assertStateCode, iso, type Q, type Trx } from '../workspace/common';

// Invoices (BUILD_SPEC §7 Invoices, ADR-005, ADR-015). A DRAFT is fully editable; ISSUE assigns the gapless number
// and freezes amounts and client; VOID keeps the number. Totals are always computed here, never taken from the
// request. Balance = total − Σ received − Σ TDS deducted; overdue is derived, never stored.

/** Invoice numbers and financial years follow the Indian calendar (§7: "April–March IST"). */
export const INVOICE_TZ = 'Asia/Kolkata';

export const invoiceQuery = (q: Q, creatorId: string) =>
  q
    .selectFrom('invoices as i')
    .leftJoin('collaborations as c', 'c.id', 'i.collaboration_id')
    .selectAll('i')
    .select([
      'c.title as collab_title',
      sql<string>`i.created_at::text`.as('at_text'),
      sql<string>`(SELECT coalesce(sum(p.amount_paise), 0)::text FROM payments p WHERE p.invoice_id = i.id)`.as(
        'received'
      ),
      sql<string>`(SELECT coalesce(sum(p.tds_deducted_paise), 0)::text FROM payments p WHERE p.invoice_id = i.id)`.as(
        'tds_paid'
      ),
      sql<string>`(SELECT coalesce((SELECT l.description FROM invoice_line_items l WHERE l.invoice_id = i.id ORDER BY l.position LIMIT 1), ''))`.as(
        'first_line'
      ),
      sql<Date | null>`(SELECT max(r.sent_at) FROM reminders r WHERE r.target_id = i.id AND r.channel = 'COPIED')`.as(
        'last_reminded'
      ),
    ])
    .where('i.creator_id', '=', creatorId);
export type InvoiceRow = Awaited<ReturnType<ReturnType<typeof invoiceQuery>['executeTakeFirstOrThrow']>>;

/** Balance of a stored invoice: nothing is due on a void one; a draft shows what it would ask for. */
export const rowBalance = (r: { status: string; total_paise: string; received: string; tds_paid: string }): number =>
  r.status === 'VOID' ? 0 : Number(r.total_paise) - Number(r.received) - Number(r.tds_paid);

export const invoiceDto = (r: InvoiceRow, today: string) => {
  const balance = rowBalance(r);
  return {
    id: r.id,
    number: r.number,
    kind: r.kind as InvoiceKind,
    status: r.status as InvoiceStatus,
    displayStatus: displayStatus(r.status as InvoiceStatus, r.due_date, balance, today),
    client: { brandId: r.brand_id, name: r.client_name },
    collaboration: r.collaboration_id && r.collab_title ? { id: r.collaboration_id, title: r.collab_title } : null,
    description: r.first_line,
    issueDate: r.issue_date,
    dueDate: r.due_date,
    subtotalPaise: Number(r.subtotal_paise),
    gstRateBp: r.gst_rate_bp,
    gstType: r.gst_type as GstType,
    cgstPaise: Number(r.cgst_paise),
    sgstPaise: Number(r.sgst_paise),
    igstPaise: Number(r.igst_paise),
    totalPaise: Number(r.total_paise),
    tdsRateBp: r.tds_rate_bp,
    expectedTdsPaise: expectedTds(Number(r.subtotal_paise), r.tds_rate_bp),
    receivedPaise: Number(r.received),
    tdsDeductedPaise: Number(r.tds_paid),
    balancePaise: Math.max(0, balance),
    lastRemindedAt: iso(r.last_reminded),
    version: r.version,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
};

export const paymentDto = (p: {
  id: string;
  invoice_id: string;
  amount_paise: string;
  tds_deducted_paise: string;
  received_on: string;
  method: string;
  reference: string | null;
  notes: string | null;
  created_at: Date;
}) => ({
  id: p.id,
  invoiceId: p.invoice_id,
  amountPaise: Number(p.amount_paise),
  tdsDeductedPaise: Number(p.tds_deducted_paise),
  receivedOn: p.received_on,
  method: p.method as PaymentMethod,
  reference: p.reference,
  notes: p.notes,
  createdAt: p.created_at.toISOString(),
});

export const loadPayments = (q: Q, invoiceId: string) =>
  q
    .selectFrom('payments')
    .selectAll()
    .where('invoice_id', '=', invoiceId)
    .orderBy('received_on')
    .orderBy('created_at')
    .execute();

export async function loadInvoice(q: Q, creatorId: string, id: string, today: string) {
  const r = await invoiceQuery(q, creatorId).where('i.id', '=', id).executeTakeFirst();
  if (!r) throw new AppError('NOT_FOUND');
  const lines = await q
    .selectFrom('invoice_line_items')
    .selectAll()
    .where('invoice_id', '=', id)
    .orderBy('position')
    .execute();
  const payments = await loadPayments(q, id);
  return {
    ...invoiceDto(r, today),
    clientAddress: r.client_address,
    clientGstin: r.client_gstin,
    clientStateCode: r.client_state_code,
    tdsSection: r.tds_section,
    notes: r.notes,
    issuedAt: iso(r.issued_at),
    voidedAt: iso(r.voided_at),
    voidReason: r.void_reason,
    lines: lines.map((l) => ({
      id: l.id,
      position: l.position,
      description: l.description,
      quantity: l.quantity,
      unitPricePaise: Number(l.unit_price_paise),
      amountPaise: Number(l.amount_paise),
    })),
    payments: payments.map(paymentDto),
    helperText: { gst: MONEY_HELP.gst, tds: MONEY_HELP.tds, balance: MONEY_HELP.balance },
  };
}

/** The creator's invoicing settings, read by every invoice write. */
export async function billingOf(q: Q, creatorId: string) {
  return q
    .selectFrom('creators')
    .select(['invoice_prefix', 'gst_registered', 'gst_state_code', 'pay_within_days'])
    .where('id', '=', creatorId)
    .executeTakeFirstOrThrow();
}

export interface Client {
  brandId: string | null;
  name: string;
  address: string | null;
  gstin: string | null;
  stateCode: string | null;
}

/** Bill-to from one of the creator's brands (its billing details) or a typed "Other client". */
export async function resolveClient(
  q: Q,
  creatorId: string,
  v: { brandId?: string | null | undefined; clientName?: string | null | undefined }
): Promise<Client> {
  if (v.brandId) {
    const b = await q
      .selectFrom('brands')
      .select(['id', 'name', 'billing_address', 'gstin', 'gst_state_code'])
      .where('id', '=', v.brandId)
      .where('creator_id', '=', creatorId)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    if (!b) throw fieldError('brandId', 'Choose one of your brands.');
    return { brandId: b.id, name: b.name, address: b.billing_address, gstin: b.gstin, stateCode: b.gst_state_code };
  }
  if (!v.clientName) throw fieldError('clientName', 'Choose a client or type their name.');
  return { brandId: null, name: v.clientName, address: null, gstin: null, stateCode: null };
}

/** The collaboration an invoice is for: one of the creator's, and with the same brand when both are given. */
export async function resolveCollab(
  q: Q,
  creatorId: string,
  collaborationId: string | null | undefined,
  brandId: string | null
) {
  if (!collaborationId) return null;
  const c = await q
    .selectFrom('collaborations')
    .select(['id', 'brand_id', 'pay_within_days', 'title'])
    .where('id', '=', collaborationId)
    .where('creator_id', '=', creatorId)
    .executeTakeFirst();
  if (!c) throw fieldError('collaborationId', 'Choose one of your collaborations.');
  if (brandId && c.brand_id && c.brand_id !== brandId)
    throw fieldError('collaborationId', 'This collaboration is with another brand.');
  return c;
}

export interface DraftInput {
  creatorId: string;
  client: Client;
  collaborationId: string | null;
  kind: InvoiceKind;
  lines: { description: string; quantity: number; unitPricePaise: number }[];
  gstRateBp: number;
  gstType?: GstType | undefined;
  tdsRateBp: number;
  tdsSection: string | null;
  dueDate: string;
  notes: string | null;
  creatorStateCode: string | null;
}

/** Totals for a draft: the GST split defaults from the two states, and the server computes every amount. */
export const totalsFor = (
  v: Pick<DraftInput, 'lines' | 'gstRateBp' | 'gstType' | 'creatorStateCode'> & { clientStateCode: string | null }
) =>
  invoiceTotals(v.lines, v.gstRateBp, v.gstType ?? defaultGstType(v.creatorStateCode, v.clientStateCode, v.gstRateBp));

export async function writeLines(trx: Trx, invoiceId: string, lines: DraftInput['lines']): Promise<void> {
  await trx.deleteFrom('invoice_line_items').where('invoice_id', '=', invoiceId).execute();
  await trx
    .insertInto('invoice_line_items')
    .values(
      lines.map((l, i) => ({
        invoice_id: invoiceId,
        position: i,
        description: l.description,
        quantity: l.quantity,
        unit_price_paise: l.unitPricePaise,
        amount_paise: l.quantity * l.unitPricePaise,
      }))
    )
    .execute();
}

/** Inserts a DRAFT with its lines; used by "New invoice" and by "Confirm the deal" (advance invoice). */
export async function insertDraft(trx: Trx, v: DraftInput): Promise<string> {
  await assertStateCode(trx, 'clientStateCode', v.client.stateCode);
  const t = totalsFor({ ...v, clientStateCode: v.client.stateCode });
  const r = await trx
    .insertInto('invoices')
    .values({
      creator_id: v.creatorId,
      collaboration_id: v.collaborationId,
      brand_id: v.client.brandId,
      kind: v.kind,
      client_name: v.client.name,
      client_address: v.client.address,
      client_gstin: v.client.gstin,
      client_state_code: v.client.stateCode,
      due_date: v.dueDate,
      subtotal_paise: t.subtotalPaise,
      gst_rate_bp: t.gstRateBp,
      gst_type: t.gstType,
      cgst_paise: t.cgstPaise,
      sgst_paise: t.sgstPaise,
      igst_paise: t.igstPaise,
      total_paise: t.totalPaise,
      tds_rate_bp: v.tdsRateBp,
      tds_section: v.tdsSection,
      notes: v.notes,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await writeLines(trx, r.id, v.lines);
  return r.id;
}

/**
 * ISSUE (§7): takes the next number of the creator's financial year from the counter row, which stays locked until
 * the transaction ends, so numbers are gapless and two issues at once never share one. The issue date and the FY
 * are the date in India.
 */
export async function issueLocked(trx: Trx, creatorId: string, id: string, now: Date = new Date()): Promise<void> {
  const inv = await trx
    .selectFrom('invoices')
    .select(['status', 'subtotal_paise'])
    .where('id', '=', id)
    .where('creator_id', '=', creatorId)
    .forUpdate()
    .executeTakeFirst();
  if (!inv) throw new AppError('NOT_FOUND');
  if (inv.status !== 'DRAFT') throw new AppError('INVALID_TRANSITION');
  if (Number(inv.subtotal_paise) <= 0) throw fieldError('lines', 'Add the amount.');
  const { invoice_prefix: prefix } = await billingOf(trx, creatorId);
  const issueDate = dateIn(INVOICE_TZ, now);
  const fy = indianFy(issueDate);
  const counter = await sql<{ seq: number }>`
    INSERT INTO invoice_number_counters (creator_id, fy, next_value) VALUES (${creatorId}, ${fy}, 2)
    ON CONFLICT (creator_id, fy) DO UPDATE SET next_value = invoice_number_counters.next_value + 1
    RETURNING next_value - 1 AS seq
  `.execute(trx);
  const seq = counter.rows[0]?.seq as number;
  await trx
    .updateTable('invoices')
    .set({
      status: 'ISSUED',
      number: invoiceNumber(prefix, fy, seq),
      fy,
      seq,
      issue_date: issueDate,
      issued_at: now,
      version: sql`version + 1`,
    })
    .where('id', '=', id)
    .execute();
}

/** Status after payments change, written in the same transaction as the payment (§7). */
export async function recomputeStatus(trx: Trx, invoiceId: string): Promise<void> {
  const inv = await trx
    .selectFrom('invoices')
    .select(['status', 'total_paise'])
    .where('id', '=', invoiceId)
    .executeTakeFirstOrThrow();
  if (inv.status === 'DRAFT' || inv.status === 'VOID') return;
  const pays = (await loadPayments(trx, invoiceId)).map((p) => ({
    amountPaise: Number(p.amount_paise),
    tdsDeductedPaise: Number(p.tds_deducted_paise),
  }));
  const total = Number(inv.total_paise);
  const status = balanceAfterPayments(total, pays) <= 0 ? 'PAID' : pays.length ? 'PARTIALLY_PAID' : 'ISSUED';
  if (status !== inv.status)
    await trx
      .updateTable('invoices')
      .set({ status, version: sql`version + 1` })
      .where('id', '=', invoiceId)
      .execute();
}
