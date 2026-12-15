import {
  uninvoicedPaise,
  endingSoon,
  revisionsOverLimit,
  rightsStatus,
  type CollabStatusCode,
  type DeliverableStatusCode,
} from '@grovyn/contracts';
import { sql } from 'kysely';
import { AppError } from '../../lib/errors';
import { iso, paise, type Q } from './common';

// Loads collaborations with everything the UI shows (BUILD_SPEC §3F): deliverables with their change requests,
// usage rights with their computed end and status, exclusivity, barter and self-reported campaign figures.

export const BARTER_HELP = 'Barter can count as income for tax. Check with your CA.' as const;

type Platform = 'INSTAGRAM' | 'YOUTUBE' | 'FACEBOOK' | 'DELIVERY_APPS' | 'WEBSITE' | 'ON_LOCATION' | 'OTHER';
type ContractStatus = 'NOT_DISCUSSED' | 'AGREED_WHATSAPP' | 'AGREED_EMAIL' | 'DRAFT_SENT' | 'SIGNED';

export async function loadDeliverables(q: Q, creatorId: string, filter: { collaborationId?: string; id?: string }) {
  let query = q
    .selectFrom('deliverables')
    .selectAll()
    .where('creator_id', '=', creatorId)
    .orderBy('sort_order')
    .orderBy('created_at');
  if (filter.collaborationId) query = query.where('collaboration_id', '=', filter.collaborationId);
  if (filter.id) query = query.where('id', '=', filter.id);
  const rows = await query.execute();
  if (!rows.length) return [];
  const revs = await q
    .selectFrom('deliverable_revisions')
    .select(['id', 'deliverable_id', 'note', 'requested_at'])
    .where(
      'deliverable_id',
      'in',
      rows.map((r) => r.id)
    )
    .orderBy('requested_at')
    .orderBy('id')
    .execute();
  return rows.map((d) => {
    const mine = revs.filter((r) => r.deliverable_id === d.id);
    return {
      id: d.id,
      collaborationId: d.collaboration_id,
      title: d.title,
      platform: d.platform as Platform,
      quantity: d.quantity,
      dueOn: d.due_on,
      publishByOn: d.publish_by_on,
      status: d.status as DeliverableStatusCode,
      revisionLimit: d.revision_limit,
      revisionsUsed: mine.length,
      overLimit: revisionsOverLimit(mine.length, d.revision_limit),
      liveUrl: d.live_url,
      publishedAt: iso(d.published_at),
      notes: d.notes,
      sortOrder: d.sort_order,
      revisions: mine.map((r) => ({ id: r.id, note: r.note, requestedAt: r.requested_at.toISOString() })),
    };
  });
}

export async function loadDeliverable(q: Q, creatorId: string, id: string) {
  const [d] = await loadDeliverables(q, creatorId, { id });
  if (!d) throw new AppError('NOT_FOUND');
  return d;
}

const collabQuery = (q: Q, creatorId: string) =>
  q
    .selectFrom('collaborations as c')
    .leftJoin('brands as b', 'b.id', 'c.brand_id')
    .leftJoin('creators as p', 'p.id', 'c.partner_creator_id')
    .leftJoin('usage_rights as u', 'u.collaboration_id', 'c.id')
    .leftJoin('barter_items as x', 'x.collaboration_id', 'c.id')
    .selectAll('c')
    .select([
      'b.name as brand_name',
      'p.display_name as partner_name',
      'p.slug as partner_slug',
      'u.scope_text',
      'u.channels',
      'u.paid_usage',
      'u.territory',
      'u.starts_on as u_starts_on',
      'u.months',
      'u.ends_on as u_ends_on',
      'u.notes as u_notes',
      'x.item as barter_item',
      'x.value_paise as barter_value',
      'x.received as barter_received',
      'x.received_on as barter_received_on',
      sql<string>`c.updated_at::text`.as('at_text'),
      sql<number>`(SELECT count(*)::int FROM deliverables d WHERE d.collaboration_id = c.id)`.as('n_total'),
      sql<number>`(SELECT count(*)::int FROM deliverables d WHERE d.collaboration_id = c.id AND d.status = 'SUBMITTED')`.as(
        'n_submitted'
      ),
      sql<number>`(SELECT count(*)::int FROM deliverables d WHERE d.collaboration_id = c.id AND d.status IN ('APPROVED', 'PUBLISHED'))`.as(
        'n_approved'
      ),
      sql<number>`(SELECT count(*)::int FROM deliverables d WHERE d.collaboration_id = c.id AND d.status = 'PUBLISHED')`.as(
        'n_published'
      ),
      // Money (P5): void invoices do not count; a draft counts as invoiced (so it is not invoiced twice), not as due.
      sql<string>`(SELECT coalesce(sum(i.subtotal_paise), 0)::text FROM invoices i WHERE i.collaboration_id = c.id AND i.status <> 'VOID')`.as(
        'm_invoiced'
      ),
      sql<string>`(SELECT coalesce(sum(pm.amount_paise), 0)::text FROM payments pm JOIN invoices i ON i.id = pm.invoice_id WHERE i.collaboration_id = c.id AND i.status <> 'VOID')`.as(
        'm_received'
      ),
      sql<string>`(SELECT coalesce(sum(i.total_paise - coalesce((SELECT sum(pm.amount_paise + pm.tds_deducted_paise) FROM payments pm WHERE pm.invoice_id = i.id), 0)), 0)::text FROM invoices i WHERE i.collaboration_id = c.id AND i.status IN ('ISSUED', 'PARTIALLY_PAID'))`.as(
        'm_balance'
      ),
    ])
    .where('c.creator_id', '=', creatorId);
type CollabRow = Awaited<ReturnType<ReturnType<typeof collabQuery>['executeTakeFirstOrThrow']>>;

export const collabDto = (c: CollabRow, today: string) => ({
  id: c.id,
  title: c.title,
  status: c.status as CollabStatusCode,
  with: {
    kind: (c.partner_creator_id ? 'CREATOR' : 'BRAND') as 'BRAND' | 'CREATOR',
    brandId: c.brand_id,
    partnerCreatorId: c.partner_creator_id,
    partnerSlug: c.partner_slug ?? null,
    name: c.brand_name ?? c.partner_name ?? '',
  },
  dealId: c.deal_id,
  agreedFeePaise: Number(c.agreed_fee_paise),
  contractStatus: c.contract_status as ContractStatus,
  deliverableCounts: { total: c.n_total, submitted: c.n_submitted, approved: c.n_approved, published: c.n_published },
  barter:
    c.barter_item !== null
      ? {
          item: c.barter_item,
          valuePaise: paise(c.barter_value) ?? 0,
          received: !!c.barter_received,
          receivedOn: c.barter_received_on,
          helperText: BARTER_HELP,
        }
      : null,
  usageRights:
    c.u_starts_on && c.u_ends_on
      ? {
          scopeText: c.scope_text ?? '',
          channels: c.channels ?? [],
          paidUsage: !!c.paid_usage,
          territory: c.territory,
          startsOn: c.u_starts_on,
          months: c.months ?? 0,
          endsOn: c.u_ends_on,
          status: rightsStatus(c.u_starts_on, c.u_ends_on, today),
          notes: c.u_notes,
        }
      : null,
  money: {
    invoicedPaise: Number(c.m_invoiced),
    receivedPaise: Number(c.m_received),
    balancePaise: Number(c.m_balance),
    uninvoicedPaise: uninvoicedPaise(Number(c.agreed_fee_paise), Number(c.m_invoiced), c.status === 'CANCELLED'),
  },
  version: c.version,
  createdAt: c.created_at.toISOString(),
  updatedAt: c.updated_at.toISOString(),
});

export async function listCollabs(
  q: Q,
  creatorId: string,
  today: string,
  f: {
    filter: 'active' | 'done' | 'all';
    brandId?: string | undefined;
    limit: number;
    cursor?: [string, string] | undefined;
  }
) {
  let query = collabQuery(q, creatorId);
  if (f.filter === 'active') query = query.where('c.status', 'not in', ['COMPLETED', 'CANCELLED']);
  if (f.filter === 'done') query = query.where('c.status', 'in', ['COMPLETED', 'CANCELLED']);
  if (f.brandId) query = query.where('c.brand_id', '=', f.brandId);
  if (f.cursor)
    query = query.where(sql<boolean>`(c.updated_at, c.id) < (${f.cursor[0]}::timestamptz, ${f.cursor[1]}::uuid)`);
  const rows = await query
    .orderBy('c.updated_at', 'desc')
    .orderBy('c.id', 'desc')
    .limit(f.limit + 1)
    .execute();
  return rows.map((r) => ({ dto: collabDto(r, today), key: [r.at_text, r.id] as [string, string] }));
}

type MetricRow = {
  id: string;
  collaboration_id: string;
  deliverable_id: string | null;
  metric: string;
  value: string | number;
  recorded_on: string;
};
export const metricDto = (m: MetricRow) => ({
  id: m.id,
  collaborationId: m.collaboration_id,
  deliverableId: m.deliverable_id,
  metric: m.metric,
  value: Number(m.value),
  recordedOn: m.recorded_on,
  source: 'SELF_REPORTED' as const,
});

export async function loadCollab(q: Q, creatorId: string, id: string, today: string) {
  const c = await collabQuery(q, creatorId).where('c.id', '=', id).executeTakeFirst();
  if (!c) throw new AppError('NOT_FOUND');
  const [deliverables, excl, metrics] = await Promise.all([
    loadDeliverables(q, creatorId, { collaborationId: id }),
    q.selectFrom('exclusivities').selectAll().where('collaboration_id', '=', id).executeTakeFirst(),
    q
      .selectFrom('campaign_metrics')
      .selectAll()
      .where('collaboration_id', '=', id)
      .orderBy('recorded_on', 'desc')
      .orderBy('id')
      .execute(),
  ]);
  return {
    ...collabDto(c, today),
    brief: c.brief,
    references: c.references,
    contractLink: c.contract_link,
    advancePct: c.advance_pct,
    payWithinDays: c.pay_within_days,
    defaultRevisionLimit: c.default_revision_limit,
    startOn: c.start_on,
    endOn: c.end_on,
    completedAt: iso(c.completed_at),
    cancelledAt: iso(c.cancelled_at),
    deliverables,
    exclusivity: excl
      ? {
          text: excl.text,
          category: excl.category,
          startsOn: excl.starts_on,
          endsOn: excl.ends_on,
          endingSoon: endingSoon(excl.ends_on, today),
        }
      : null,
    metrics: metrics.map(metricDto),
  };
}
