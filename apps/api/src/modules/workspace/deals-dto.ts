import type { ActivityKind, DealSource, DealStage } from '@grovyn/contracts';
import { AppError } from '../../lib/errors';
import { iso, paise, type Q } from './common';

// Row → DTO for deals and their activity log, shared by the deal, inbox and brand services.

type ActivityRow = {
  id: string;
  deal_id: string;
  kind: string;
  body: string | null;
  from_stage: string | null;
  to_stage: string | null;
  at: Date;
};
export const activityDto = (a: ActivityRow) => ({
  id: a.id,
  dealId: a.deal_id,
  kind: a.kind as ActivityKind,
  body: a.body,
  fromStage: a.from_stage as DealStage | null,
  toStage: a.to_stage as DealStage | null,
  at: a.at.toISOString(),
});

type LostReason = 'BUDGET_TOO_LOW' | 'NO_REPLY' | 'CHOSE_SOMEONE_ELSE' | 'TIMING' | 'NOT_RIGHT_FIT' | 'OTHER';

export const dealQuery = (q: Q, creatorId: string) =>
  q
    .selectFrom('deals as d')
    .innerJoin('brands as b', 'b.id', 'd.brand_id')
    .selectAll('d')
    .select(['b.name as brand_name', 'b.source as brand_source'])
    .where('d.creator_id', '=', creatorId)
    .where('d.deleted_at', 'is', null);
export type DealRow = Awaited<ReturnType<ReturnType<typeof dealQuery>['executeTakeFirstOrThrow']>>;

export const dealDto = (d: DealRow) => ({
  id: d.id,
  brand: { id: d.brand_id, name: d.brand_name, source: d.brand_source as DealSource },
  title: d.title,
  servicesText: d.services_text,
  stage: d.stage as DealStage,
  source: d.source as DealSource,
  valuePaise: paise(d.estimated_value_paise),
  expectedCloseOn: d.expected_close_on,
  nextFollowUpOn: d.next_follow_up_on,
  lastContactAt: iso(d.last_contact_at),
  lostReason: d.lost_reason as LostReason | null,
  wonAt: iso(d.won_at),
  lostAt: iso(d.lost_at),
  collaborationId: d.collaboration_id,
  fromGrovynEnquiry: d.brand_enquiry_id !== null,
  notes: d.notes,
  links: d.links,
  version: d.version,
  createdAt: d.created_at.toISOString(),
  updatedAt: d.updated_at.toISOString(),
});

export async function loadDeal(q: Q, creatorId: string, id: string) {
  const d = await dealQuery(q, creatorId).where('d.id', '=', id).executeTakeFirst();
  if (!d) throw new AppError('NOT_FOUND');
  return dealDto(d);
}
