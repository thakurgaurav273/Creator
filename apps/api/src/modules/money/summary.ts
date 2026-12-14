import {
  csvCell,
  csvRupees,
  displayStatus,
  fyRange,
  indianFy,
  INVOICE_DISPLAY_LABELS,
  MONEY_HELP,
  PAYMENT_METHOD_LABELS,
  type InvoiceStatus,
  type MoneyExportQuery,
  type MoneySummaryQuery,
  type PaymentMethod,
} from '@grovyn/contracts';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ServiceDeps } from '../../deps';
import { audit } from '../../lib/audit';
import { fieldError } from '../../lib/errors';
import { BARTER_HELP } from '../workspace/collab-load';
import { creatorCtx, type Q } from '../workspace/common';

// Money summaries (WS moneyNow L465, §8 GET /me/money/summary, /barter, /export.csv). Numbers come from the creator's
// own records only; Grovyn never estimates or fills in money.

type In<T extends z.ZodType> = z.infer<T>;
type Meta = { ipHash: Buffer | null; requestId: string | null };

const BALANCE_SQL = sql<string>`(i.total_paise - coalesce((SELECT sum(p.amount_paise + p.tds_deducted_paise) FROM payments p WHERE p.invoice_id = i.id), 0))`;
const monthStart = (today: string) => `${today.slice(0, 7)}-01`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

/**
 * The money strip on Today and the Money KPIs (WS L465), as of `today` in the creator's timezone:
 * received this month (payments recorded), outstanding (balance not yet overdue), overdue, won-not-invoiced
 * (agreed fees not on any non-void invoice, before GST) and barter received.
 */
export async function moneyKpis(q: Q, creatorId: string, today: string) {
  const r = await q
    .selectNoFrom([
      sql<string>`(SELECT coalesce(sum(amount_paise), 0)::text FROM payments WHERE creator_id = ${creatorId} AND received_on BETWEEN ${monthStart(today)}::date AND ${today}::date)`.as(
        'received'
      ),
      sql<string>`(SELECT coalesce(sum(${BALANCE_SQL}), 0)::text FROM invoices i WHERE i.creator_id = ${creatorId} AND i.status IN ('ISSUED', 'PARTIALLY_PAID') AND i.due_date >= ${today}::date)`.as(
        'outstanding'
      ),
      sql<string>`(SELECT coalesce(sum(${BALANCE_SQL}), 0)::text FROM invoices i WHERE i.creator_id = ${creatorId} AND i.status IN ('ISSUED', 'PARTIALLY_PAID') AND i.due_date < ${today}::date)`.as(
        'overdue'
      ),
      sql<string>`(SELECT coalesce(sum(greatest(0, c.agreed_fee_paise - coalesce((SELECT sum(i.subtotal_paise) FROM invoices i WHERE i.collaboration_id = c.id AND i.status <> 'VOID'), 0))), 0)::text FROM collaborations c WHERE c.creator_id = ${creatorId} AND c.status <> 'CANCELLED')`.as(
        'uninvoiced'
      ),
      sql<string>`(SELECT coalesce(sum(value_paise), 0)::text FROM barter_items WHERE creator_id = ${creatorId} AND received)`.as(
        'barter'
      ),
      sql<boolean>`(EXISTS (SELECT 1 FROM invoices WHERE creator_id = ${creatorId}) OR EXISTS (SELECT 1 FROM expenses WHERE creator_id = ${creatorId}) OR EXISTS (SELECT 1 FROM barter_items WHERE creator_id = ${creatorId}))`.as(
        'has_money'
      ),
    ])
    .executeTakeFirstOrThrow();
  return {
    kpis: {
      receivedThisMonthPaise: Number(r.received),
      outstandingPaise: Number(r.outstanding),
      overduePaise: Number(r.overdue),
      wonNotInvoicedPaise: Number(r.uninvoiced),
      barterReceivedPaise: Number(r.barter),
    },
    hasMoney: r.has_money,
  };
}

function period(today: string, from?: string, to?: string) {
  const fy = fyRange(indianFy(today));
  const p = { from: from ?? fy.from, to: to ?? fy.to };
  if (p.from > p.to) throw fieldError('to', 'The end date must be on or after the start date.');
  return p;
}

export function createMoneySummaryService(d: ServiceDeps) {
  const { db } = d;

  /** Non-draft invoices with their money, for summaries and the export. */
  const issuedInvoices = (creatorId: string, from: string, to: string) =>
    db
      .selectFrom('invoices as i')
      .select([
        'i.id',
        'i.number',
        'i.status',
        'i.brand_id',
        'i.client_name',
        'i.issue_date',
        'i.due_date',
        'i.subtotal_paise',
        'i.total_paise',
        sql<string>`(i.cgst_paise + i.sgst_paise + i.igst_paise)::text`.as('gst'),
        sql<string>`(SELECT coalesce(sum(p.amount_paise), 0)::text FROM payments p WHERE p.invoice_id = i.id)`.as(
          'received'
        ),
        sql<string>`(SELECT coalesce(sum(p.tds_deducted_paise), 0)::text FROM payments p WHERE p.invoice_id = i.id)`.as(
          'tds_paid'
        ),
        sql<string>`(SELECT coalesce((SELECT l.description FROM invoice_line_items l WHERE l.invoice_id = i.id ORDER BY l.position LIMIT 1), ''))`.as(
          'first_line'
        ),
      ])
      .where('i.creator_id', '=', creatorId)
      .where('i.status', '<>', 'DRAFT')
      .where('i.issue_date', '>=', from)
      .where('i.issue_date', '<=', to)
      .orderBy('i.issue_date')
      .orderBy('i.seq')
      .execute();

  const paymentsIn = (creatorId: string, from: string, to: string) =>
    db
      .selectFrom('payments as p')
      .innerJoin('invoices as i', 'i.id', 'p.invoice_id')
      .select([
        'p.id',
        'p.received_on',
        'p.amount_paise',
        'p.tds_deducted_paise',
        'p.method',
        'p.reference',
        'i.number',
        'i.brand_id',
        'i.client_name',
      ])
      .where('p.creator_id', '=', creatorId)
      .where('p.received_on', '>=', from)
      .where('p.received_on', '<=', to)
      .orderBy('p.received_on')
      .orderBy('p.created_at')
      .execute();

  const barterRows = (creatorId: string) =>
    db
      .selectFrom('barter_items as x')
      .innerJoin('collaborations as c', 'c.id', 'x.collaboration_id')
      .leftJoin('brands as b', 'b.id', 'c.brand_id')
      .leftJoin('creators as p', 'p.id', 'c.partner_creator_id')
      .select([
        'x.collaboration_id',
        'c.title',
        sql<string>`coalesce(b.name, p.display_name, '')`.as('with'),
        'x.item',
        'x.value_paise',
        'x.received',
        'x.received_on',
        'x.created_at',
      ])
      .where('x.creator_id', '=', creatorId)
      .orderBy('x.created_at', 'desc')
      .execute();

  return {
    async summary(userId: string, q: In<typeof MoneySummaryQuery>) {
      const c = await creatorCtx(db, userId);
      const p = period(c.today, q.from, q.to);
      const { kpis, hasMoney } = await moneyKpis(db, c.id, c.today);
      const invs = await issuedInvoices(c.id, p.from, p.to);
      const pays = await paymentsIn(c.id, p.from, p.to);
      const exp = await db
        .selectFrom('expenses')
        .select(sql<string>`coalesce(sum(amount_paise), 0)::text`.as('n'))
        .where('creator_id', '=', c.id)
        .where('spent_on', '>=', p.from)
        .where('spent_on', '<=', p.to)
        .executeTakeFirstOrThrow();
      const live = invs.filter((i) => i.status !== 'VOID');

      type G = {
        key: string;
        label: string;
        count: number;
        invoicedPaise: number;
        receivedPaise: number;
        balancePaise: number;
      };
      const groups = new Map<string, G>();
      const g = (key: string, label: string) => {
        let x = groups.get(key);
        if (!x) groups.set(key, (x = { key, label, count: 0, invoicedPaise: 0, receivedPaise: 0, balancePaise: 0 }));
        return x;
      };
      const clientKey = (brandId: string | null, name: string) =>
        brandId ? `brand:${brandId}` : `client:${name.toLowerCase()}`;
      for (const i of live) {
        const balance = Number(i.total_paise) - Number(i.received) - Number(i.tds_paid);
        const status = displayStatus(i.status as InvoiceStatus, i.due_date, balance, c.today);
        const x =
          q.groupBy === 'month'
            ? g((i.issue_date as string).slice(0, 7), monthLabel(i.issue_date as string))
            : q.groupBy === 'brand'
              ? g(clientKey(i.brand_id, i.client_name), i.client_name)
              : g(status, INVOICE_DISPLAY_LABELS[status]);
        x.count += 1;
        x.invoicedPaise += Number(i.total_paise);
        x.balancePaise += Math.max(0, balance);
        if (q.groupBy === 'status') x.receivedPaise += Number(i.received);
      }
      // Received is counted when the money came in (by month or client); by status it is per invoice (above).
      if (q.groupBy !== 'status')
        for (const pm of pays) {
          const x =
            q.groupBy === 'month'
              ? g(pm.received_on.slice(0, 7), monthLabel(pm.received_on))
              : g(clientKey(pm.brand_id, pm.client_name), pm.client_name);
          x.receivedPaise += Number(pm.amount_paise);
        }
      const ordered = [...groups.values()].sort((a, b) =>
        q.groupBy === 'month'
          ? a.key.localeCompare(b.key)
          : b.invoicedPaise - a.invoicedPaise || a.label.localeCompare(b.label)
      );

      return {
        today: c.today,
        from: p.from,
        to: p.to,
        kpis,
        period: {
          invoiceCount: live.length,
          invoicedPaise: live.reduce((s, i) => s + Number(i.total_paise), 0),
          gstPaise: live.reduce((s, i) => s + Number(i.gst), 0),
          receivedPaise: pays.reduce((s, x) => s + Number(x.amount_paise), 0),
          tdsDeductedPaise: pays.reduce((s, x) => s + Number(x.tds_deducted_paise), 0),
          expensesPaise: Number(exp.n),
        },
        groupBy: q.groupBy,
        groups: ordered,
        hasMoney,
        helperText: `${MONEY_HELP.records} ${MONEY_HELP.balance}`,
      };
    },

    async barter(userId: string) {
      const c = await creatorCtx(db, userId);
      const rows = await barterRows(c.id);
      const items = rows.map((r) => ({
        collaborationId: r.collaboration_id,
        collaborationTitle: r.title,
        with: r.with,
        item: r.item,
        valuePaise: Number(r.value_paise),
        received: r.received,
        receivedOn: r.received_on,
      }));
      return {
        items,
        totalPaise: items.reduce((s, x) => s + x.valuePaise, 0),
        receivedPaise: items.filter((x) => x.received).reduce((s, x) => s + x.valuePaise, 0),
        helperText: BARTER_HELP,
      };
    },

    /** CSV of invoices, payments, expenses and barter (all time unless a range is given). Audited as an export. */
    async exportCsv(
      userId: string,
      q: In<typeof MoneyExportQuery>,
      meta: Meta
    ): Promise<{ filename: string; csv: string }> {
      const c = await creatorCtx(db, userId);
      const from = q.from ?? '1900-01-01';
      const to = q.to ?? '9999-12-31';
      if (from > to) throw fieldError('to', 'The end date must be on or after the start date.');
      const header = [
        'type',
        'date',
        'number',
        'client',
        'description',
        'status',
        'amount_before_gst_inr',
        'gst_inr',
        'total_inr',
        'received_inr',
        'tds_inr',
        'balance_inr',
      ];
      const rows: (string | number | null)[][] = [];
      for (const i of await issuedInvoices(c.id, from, to)) {
        const balance = i.status === 'VOID' ? 0 : Number(i.total_paise) - Number(i.received) - Number(i.tds_paid);
        rows.push([
          'invoice',
          i.issue_date,
          i.number,
          i.client_name,
          i.first_line,
          INVOICE_DISPLAY_LABELS[displayStatus(i.status as InvoiceStatus, i.due_date, balance, c.today)],
          csvRupees(Number(i.subtotal_paise)),
          csvRupees(Number(i.gst)),
          csvRupees(Number(i.total_paise)),
          csvRupees(Number(i.received)),
          csvRupees(Number(i.tds_paid)),
          csvRupees(Math.max(0, balance)),
        ]);
      }
      for (const p of await paymentsIn(c.id, from, to))
        rows.push([
          'payment',
          p.received_on,
          p.number,
          p.client_name,
          [PAYMENT_METHOD_LABELS[p.method as PaymentMethod], p.reference].filter(Boolean).join(' '),
          '',
          '',
          '',
          '',
          csvRupees(Number(p.amount_paise)),
          csvRupees(Number(p.tds_deducted_paise)),
          '',
        ]);
      const expenses = await db
        .selectFrom('expenses as e')
        .leftJoin('collaborations as col', 'col.id', 'e.collaboration_id')
        .select(['e.spent_on', 'e.description', 'e.amount_paise', 'col.title'])
        .where('e.creator_id', '=', c.id)
        .where('e.spent_on', '>=', from)
        .where('e.spent_on', '<=', to)
        .orderBy('e.spent_on')
        .execute();
      for (const e of expenses)
        rows.push([
          'expense',
          e.spent_on,
          '',
          e.title ?? '',
          e.description,
          '',
          '',
          '',
          csvRupees(Number(e.amount_paise)),
          '',
          '',
          '',
        ]);
      for (const b of await barterRows(c.id)) {
        const on = b.received_on ?? b.created_at.toISOString().slice(0, 10);
        if (on < from || on > to) continue;
        rows.push([
          'barter',
          on,
          '',
          b.with,
          `${b.title}: ${b.item}`,
          b.received ? 'Received' : 'Not received',
          '',
          '',
          csvRupees(Number(b.value_paise)),
          '',
          '',
          '',
        ]);
      }
      await audit(db, {
        actorType: 'CREATOR',
        actorUserId: userId,
        category: 'EXPORTS',
        action: 'money.export',
        subjectType: 'creator',
        subjectId: c.id,
        details: { from: q.from ?? null, to: q.to ?? null, rows: rows.length },
        ...meta,
      });
      const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
      return { filename: `grovyn-money-${c.today}.csv`, csv };
    },
  };
}
